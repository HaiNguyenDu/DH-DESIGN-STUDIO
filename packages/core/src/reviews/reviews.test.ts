import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReviewFrameSchema, ReviewRoundSchema, type ReviewFrame, type ServerEvent } from '@studio/contract';
import { ProjectState, StudioCore, StudioError, computeFrameVersion, listFrames, snapshotPath, type ReviewProject } from '../index.js';
import { FakeRenderer, PROJECT, WS, makeProject, sleep, type Fixture } from '../testing/fake-renderer.js';
import { snapshotReviewRound, startReviewRound, submitReviewFrame, type CaptureSnapshot } from './rounds.js';

const REF = `${WS}/${PROJECT}`;
const SCREENS = ['S01', 'S03', 'S07'];

const readJson = async (dir: string, rel: string) => JSON.parse(await readFile(join(dir, rel), 'utf8'));
const exists = (path: string) => readFile(path).then(() => true, () => false);

async function setStatus(dir: string, code: string, status: string): Promise<void> {
  const rel = `screens/${code}/screen.json`;
  await writeFile(join(dir, rel), JSON.stringify({ ...(await readJson(dir, rel)), status }, null, 2));
}

async function projectOf(dir: string): Promise<ReviewProject> {
  const state = new ProjectState(WS, PROJECT, dir);
  await state.rescan();
  return { ref: REF, dir, project: state.project!, frames: listFrames(state), fallback: (rel) => state.file(rel) };
}

const failure = async (work: () => Promise<unknown>): Promise<StudioError> => {
  try {
    await work();
  } catch (error) {
    if (error instanceof StudioError) return error;
    throw error;
  }
  throw new Error('Không ném lỗi');
};

/** Review hợp lệ của `frame` với mọi điểm bằng `score`. */
const reviewOf = (frame: string, score = 4, extra: Partial<ReviewFrame> = {}): ReviewFrame => ({
  schemaVersion: 1,
  frame,
  frameVersion: 'aaaaaaaaaaaa',
  reviewer: 'reviewer-theory',
  scores: { hierarchy: score, layout: score, consistency: score, antiAi: score, specUx: score, accessibility: score, realism: score, polish: score },
  verdict: score >= 4 ? 'PASS' : 'REVISE',
  fixes: [],
  ...extra,
});

let fixture: Fixture;
beforeEach(async () => {
  fixture = await makeProject(SCREENS);
  // S07 và trạng thái của nó cùng một màn: đặt in-review để mở vòng được.
  await setStatus(fixture.dir, 'S07', 'in-review');
});
afterEach(() => rm(fixture.home, { recursive: true, force: true }));

describe('AC13: startReviewRound', () => {
  it('vòng mới = số lớn nhất + 1 (hai chữ số), lấy quy tắc của vòng trước, đóng vòng open cũ', async () => {
    const result = await startReviewRound(await projectOf(fixture.dir), { frames: ['S03', 'S07@het-gio'] }, new Date('2026-10-30T10:00:00.000Z'));
    expect(result.round).toEqual({
      schemaVersion: 1,
      round: 2,
      status: 'open',
      startedAt: '2026-10-30T10:00:00.000Z',
      frames: ['S03', 'S07@het-gio'],
      rules: (await readJson(fixture.dir, 'reviews/round-01/round.json')).rules,
    });
    expect(result.closed).toEqual([1]);
    expect(result.path).toBe(join(fixture.dir, 'reviews/round-02/round.json'));
    expect(ReviewRoundSchema.parse(await readJson(fixture.dir, 'reviews/round-02/round.json'))).toEqual(result.round);
    expect((await readJson(fixture.dir, 'reviews/round-01/round.json')).status).toBe('closed');
  });

  it('số vòng theo thư mục lớn nhất, kể cả thư mục chưa có round.json hợp lệ', async () => {
    await mkdir(join(fixture.dir, 'reviews/round-09'), { recursive: true });
    const result = await startReviewRound(await projectOf(fixture.dir), { frames: ['S03'] });
    expect(result.round.round).toBe(10);
    expect(result.path).toBe(join(fixture.dir, 'reviews/round-10/round.json'));
  });

  it('frame không có: FRAME_NOT_FOUND kèm danh sách, không ghi file', async () => {
    const error = await failure(async () => startReviewRound(await projectOf(fixture.dir), { frames: ['S03', 'S99', 'S07@khong-co'] }));
    expect(error.code).toBe('FRAME_NOT_FOUND');
    expect(error.detail).toEqual({ frames: ['S99', 'S07@khong-co'] });
    expect(await readdir(join(fixture.dir, 'reviews'))).toEqual(['round-01']);
  });

  it('màn không ở in-review: REVIEW_NOT_READY kèm frame vi phạm, không ghi file', async () => {
    const before = await readFile(join(fixture.dir, 'reviews/round-01/round.json'), 'utf8');
    const error = await failure(async () => startReviewRound(await projectOf(fixture.dir), { frames: ['S01', 'S03', 'S07'] }));
    expect(error.code).toBe('REVIEW_NOT_READY');
    expect(error.detail).toEqual({ frames: [{ frame: 'S01', status: 'approved' }] });
    expect(await readdir(join(fixture.dir, 'reviews'))).toEqual(['round-01']);
    expect(await readFile(join(fixture.dir, 'reviews/round-01/round.json'), 'utf8')).toBe(before);
  });
});

describe('AC14: submitReviewFrame', () => {
  it('ghi vào vòng open mới nhất, giữ nguyên mã frame trong tên file, verdict tính lại', async () => {
    const ctx = await projectOf(fixture.dir);
    const result = await submitReviewFrame(ctx, { frame: 'S07@het-gio', review: reviewOf('S07@het-gio', 4, { verdict: 'REVISE' }) });
    expect(result).toEqual({ project: REF, round: 1, frame: 'S07@het-gio', verdict: 'PASS', verdictAdjusted: true, path: join(fixture.dir, 'reviews/round-01/frames/S07@het-gio.json') });
    expect(ReviewFrameSchema.parse(await readJson(fixture.dir, 'reviews/round-01/frames/S07@het-gio.json')).verdict).toBe('PASS');

    const kept = await submitReviewFrame(ctx, { frame: 'S03', review: reviewOf('S03', 3) });
    expect(kept).toMatchObject({ verdict: 'REVISE', verdictAdjusted: false });
  });

  it('blocker còn open: REVISE dù điểm đủ', async () => {
    const fix = { id: 'F1', severity: 'blocker', node: 'S07.timer', problem: 'Đỏ quá sớm', proposal: 'Dùng text.secondary', status: 'open' } as const;
    const result = await submitReviewFrame(await projectOf(fixture.dir), { frame: 'S07', review: reviewOf('S07', 5, { fixes: [fix] }) });
    expect(result).toMatchObject({ verdict: 'REVISE', verdictAdjusted: true });
  });

  it('sai schema: REVIEW_INVALID kèm issues[{ path, message }], không ghi file', async () => {
    const bad = { ...reviewOf('S03'), scores: { ...reviewOf('S03').scores, layout: 7 }, extra: true };
    const error = await failure(async () => submitReviewFrame(await projectOf(fixture.dir), { frame: 'S03', review: bad }));
    expect(error.code).toBe('REVIEW_INVALID');
    const issues = (error.detail as { issues: { path: string; message: string }[] }).issues;
    expect(issues.map((item) => item.path)).toEqual(expect.arrayContaining(['scores.layout', '']));
    for (const item of issues) expect(item.message).toEqual(expect.any(String));
    expect(await exists(join(fixture.dir, 'reviews/round-01/frames/S03.json'))).toBe(true);
    expect((await readJson(fixture.dir, 'reviews/round-01/frames/S03.json')).scores.layout).toBe(4);
  });

  it('frame trong file khác --frame, hoặc không thuộc vòng: REVIEW_INVALID ở path frame', async () => {
    const ctx = await projectOf(fixture.dir);
    const mismatch = await failure(() => submitReviewFrame(ctx, { frame: 'S03', review: reviewOf('S07') }));
    expect(mismatch.code).toBe('REVIEW_INVALID');
    expect(mismatch.detail).toEqual({ issues: [{ path: 'frame', message: expect.stringContaining('S03') }] });

    const outside = await failure(() => submitReviewFrame(ctx, { frame: 'S01', review: reviewOf('S01') }));
    expect(outside.code).toBe('REVIEW_INVALID');
    expect(outside.detail).toEqual({ issues: [{ path: 'frame', message: expect.stringContaining('không thuộc vòng 1') }] });
    expect(await exists(join(fixture.dir, 'reviews/round-01/frames/S01.json'))).toBe(false);
  });

  it('vòng đã đóng: ROUND_CLOSED (mặc định và khi chỉ định); vòng không có: ROUND_NOT_FOUND', async () => {
    await startReviewRound(await projectOf(fixture.dir), { frames: ['S03'] });
    const ctx = await projectOf(fixture.dir);
    expect((await failure(() => submitReviewFrame(ctx, { frame: 'S03', round: 1, review: reviewOf('S03') }))).code).toBe('ROUND_CLOSED');
    expect((await failure(() => submitReviewFrame(ctx, { frame: 'S03', round: 7, review: reviewOf('S03') }))).code).toBe('ROUND_NOT_FOUND');
    expect(await submitReviewFrame(ctx, { frame: 'S03', review: reviewOf('S03') })).toMatchObject({ round: 2 });

    const round = await readJson(fixture.dir, 'reviews/round-02/round.json');
    await writeFile(join(fixture.dir, 'reviews/round-02/round.json'), JSON.stringify({ ...round, status: 'closed' }));
    expect((await failure(async () => submitReviewFrame(await projectOf(fixture.dir), { frame: 'S03', review: reviewOf('S03') }))).code).toBe('ROUND_CLOSED');

    await rm(join(fixture.dir, 'reviews'), { recursive: true });
    expect((await failure(async () => submitReviewFrame(await projectOf(fixture.dir), { frame: 'S03', review: reviewOf('S03') }))).code).toBe('ROUND_NOT_FOUND');
  });
});

describe('AC15: snapshotReviewRound', () => {
  it('chép ảnh 2x có sẵn trong .studio, chụp ảnh còn thiếu; xoá .studio rồi ảnh của vòng vẫn còn', async () => {
    const ctx = await projectOf(fixture.dir);
    const cachedPng = new Uint8Array([9, 9, 9]);
    const capturedPng = new Uint8Array([7, 7]);
    // S03 có sẵn ảnh light trong .studio; mọi ảnh khác phải chụp.
    const s03 = ctx.frames.find((frame) => frame.id === 'S03')!;
    const version = (await computeFrameVersion(fixture.dir, s03))!;
    const cachedFile = snapshotPath(fixture.dir, 'S03', version, 'light', '2x');
    await mkdir(join(cachedFile, '..'), { recursive: true });
    await writeFile(cachedFile, cachedPng);

    const captured: string[] = [];
    const capture: CaptureSnapshot = async (frame, theme) => {
      captured.push(`${frame.id}/${theme}`);
      return { version: (await computeFrameVersion(fixture.dir, frame))!, png: capturedPng };
    };
    const result = await snapshotReviewRound(ctx, {}, capture);
    expect(result.round).toBe(1);
    expect(result.errors).toEqual([]);
    expect(captured.sort()).toEqual(['S03/dark', 'S07/dark', 'S07/light', 'S07@het-gio/dark', 'S07@het-gio/light']);
    expect(result.images).toHaveLength(6);
    expect(result.images.find((image) => image.frame === 'S03' && image.theme === 'light')).toEqual({
      frame: 'S03',
      version,
      theme: 'light',
      source: 'cache',
      path: join(fixture.dir, `reviews/round-01/snapshots/S03/${version}/light@2x.png`),
    });

    await rm(join(fixture.dir, '.studio'), { recursive: true, force: true });
    for (const image of result.images) {
      expect(new Uint8Array(await readFile(image.path))).toEqual(image.source === 'cache' ? cachedPng : capturedPng);
    }
  });

  it('frame không chụp được nằm trong errors, ảnh khác vẫn ghi', async () => {
    await rm(join(fixture.dir, 'screens/S03/index.html'));
    const ctx = await projectOf(fixture.dir);
    const result = await snapshotReviewRound(ctx, {}, async (frame) => (frame.id === 'S03' ? { error: { code: 'FILE_MISSING', file: frame.file, message: 'Không có file' } } : { version: 'bbbbbbbbbbbb', png: new Uint8Array([1]) }));
    expect(result.errors.map((error) => [error.frame, error.theme, error.code])).toEqual([
      ['S03', 'light', 'FILE_MISSING'],
      ['S03', 'dark', 'FILE_MISSING'],
    ]);
    expect(result.images).toHaveLength(4);
  });
});

describe('AC16: StudioCore và watcher', () => {
  let core: StudioCore;
  let renderer: FakeRenderer;
  let events: ServerEvent[];

  const waitFor = async (probe: () => boolean, what: string): Promise<void> => {
    const deadline = Date.now() + 10_000;
    while (!probe()) {
      if (Date.now() > deadline) throw new Error(`Hết giờ chờ ${what}; sự kiện: ${events.map((event) => event.event).join(', ')}`);
      await sleep(25);
    }
  };

  beforeEach(async () => {
    renderer = new FakeRenderer();
    events = [];
    core = new StudioCore({ home: fixture.home, renderer, debounceMs: 40 });
    core.on((event) => events.push(event));
    await core.start();
    await core.idle();
    await sleep(250);
    await core.idle();
  }, 30_000);
  afterEach(() => core.stop());

  it('listReviews: verdict tính lại lúc đọc, đếm fix theo mức và trạng thái, frame chưa nộp là null', async () => {
    const response = await core.listReviews(WS, PROJECT);
    expect(response.project).toBe(REF);
    const [round] = response.rounds;
    expect(round).toMatchObject({ round: 1, status: 'open', startedAt: '2026-10-30T09:00:00+07:00' });
    expect(round!.frames.map((frame) => frame.frame)).toEqual(['S03', 'S07', 'S07@het-gio']);
    const s07 = round!.frames[1]!;
    expect(s07.review?.verdict).toBe('REVISE');
    expect(s07.fixes.blocker).toEqual({ open: 1, fixed: 0, verified: 0 });
    expect(s07.snapshots).toEqual([]);
    expect(round!.frames[2]!.review).toBeNull();

    // Verdict trong file sai (PASS dù blocker còn open): đọc ra vẫn là REVISE.
    const rel = 'reviews/round-01/frames/S07.json';
    await writeFile(join(fixture.dir, rel), JSON.stringify({ ...(await readJson(fixture.dir, rel)), verdict: 'PASS' }));
    await waitFor(() => events.some((event) => event.event === 'review.updated'), 'review.updated');
    expect((await core.listReviews(WS, PROJECT)).rounds[0]!.frames[1]!.review?.verdict).toBe('REVISE');
  });

  it('start, submit, snapshot qua core: GET thấy ngay, phát review.updated đúng vòng, không render lại frame vì ảnh chốt', async () => {
    const started = await core.startReview(WS, PROJECT, { frames: ['S03', 'S07'] });
    expect(started.round.round).toBe(2);
    expect(events.filter((event) => event.event === 'review.updated').map((event) => event.data)).toEqual(
      expect.arrayContaining([{ project: REF, round: 2 }, { project: REF, round: 1 }]),
    );
    const rounds = (await core.listReviews(WS, PROJECT)).rounds;
    expect(rounds.map((round) => [round.round, round.status])).toEqual([[1, 'closed'], [2, 'open']]);

    await core.submitReview(WS, PROJECT, { frame: 'S03', review: reviewOf('S03') });
    expect((await core.listReviews(WS, PROJECT)).rounds[1]!.frames[0]!.review?.verdict).toBe('PASS');

    await sleep(300);
    await core.idle();
    const renders = renderer.requests.length;
    events.length = 0;
    const snapshot = await core.snapshotReview(WS, PROJECT, {});
    expect(snapshot.errors).toEqual([]);
    expect(snapshot.images.every((image) => image.source === 'cache')).toBe(true);
    await sleep(400);
    await core.idle();
    expect(renderer.requests.length).toBe(renders);
    expect(events.filter((event) => event.event === 'frame.changed')).toEqual([]);
    expect(events.filter((event) => event.event === 'review.updated').map((event) => event.data)).toContainEqual({ project: REF, round: 2 });
    const s03 = (await core.listReviews(WS, PROJECT)).rounds[1]!.frames[0]!;
    expect(s03.snapshots).toEqual([{ version: snapshot.images[0]!.version, themes: ['dark', 'light'] }]);
  });

  it('file review sai schema: giữ bản hợp lệ gần nhất, phát project.error và review.updated', async () => {
    const rel = 'reviews/round-01/frames/S03.json';
    await writeFile(join(fixture.dir, rel), JSON.stringify({ ...(await readJson(fixture.dir, rel)), verdict: 'MAYBE' }));
    await waitFor(() => events.some((event) => event.event === 'project.error'), 'project.error');
    const error = events.find((event) => event.event === 'project.error');
    expect(error?.data).toMatchObject({ project: REF, errors: [expect.objectContaining({ file: rel, path: 'verdict' })] });
    expect(events.filter((event) => event.event === 'review.updated').map((event) => event.data)).toContainEqual({ project: REF, round: 1 });
    expect((await core.listReviews(WS, PROJECT)).rounds[0]!.frames[0]!.review?.verdict).toBe('PASS');
  });
});
