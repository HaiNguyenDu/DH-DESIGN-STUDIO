import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ReviewFrameSchema, ReviewRoundSchema } from '@studio/contract';
import { REF, FakeRenderer, boot, cleanup, forbiddenRenderer, makeHome, readText, stopAll, studio } from '../test/helpers.js';
import type { RunningServer } from '../../../apps/server/src/main.js';

const readJson = async (dir: string, rel: string) => JSON.parse(await readText(dir, rel));

const review = (frame: string, score = 4, verdict: 'PASS' | 'REVISE' = 'PASS') => ({
  schemaVersion: 1,
  frame,
  frameVersion: 'aaaaaaaaaaaa',
  reviewer: 'reviewer-theory',
  scores: { hierarchy: score, layout: score, consistency: score, antiAi: score, specUx: score, accessibility: score, realism: score, polish: score },
  verdict,
  fixes: [],
});

/** Cùng một kịch bản cho hai chế độ: server tắt (renderer giả cục bộ) và server bật (renderer cục bộ bị cấm, mọi việc qua REST). */
describe.each(['local', 'server'] as const)('AC13–AC15: studio review, chế độ %s', (mode) => {
  let home: string;
  let dir: string;
  let fake: FakeRenderer;
  let server: RunningServer | undefined;

  beforeEach(async () => {
    ({ home, projectDir: dir } = await makeHome());
    const s07 = await readJson(dir, 'screens/S07/screen.json');
    await writeFile(join(dir, 'screens/S07/screen.json'), JSON.stringify({ ...s07, status: 'in-review' }, null, 2));
    fake = new FakeRenderer({ concurrency: 2 });
    if (mode === 'server') {
      server = await boot(home, { core: { renderer: fake, debounceMs: 40 } });
      await server.core.idle();
    }
  }, 30_000);
  afterEach(async () => {
    await stopAll();
    server = undefined;
    await cleanup(home);
  });

  const cli = (...argv: string[]) => studio(home, argv, mode === 'server' ? forbiddenRenderer : () => fake);
  const writeReview = async (name: string, content: unknown) => {
    const path = join(home, name);
    await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content));
    return path;
  };

  it('start: mở round-02, đóng round-01, in JSON; frame không có là 3; màn chưa in-review là 4 kèm danh sách, không ghi gì', async () => {
    const missing = await cli('review', 'start', REF, '--frames', 'S03,S99', '--json');
    expect(missing.code).toBe(3);
    expect(missing.err.error).toMatchObject({ code: 'FRAME_NOT_FOUND', frames: ['S99'] });

    const blocked = await cli('review', 'start', REF, '--frames', 'S01,S03,S02', '--json');
    expect(blocked.code).toBe(4);
    expect(blocked.stdout).toBe('');
    expect(blocked.err.error).toMatchObject({ code: 'REVIEW_NOT_READY', frames: [{ frame: 'S01', status: 'approved' }, { frame: 'S02', status: 'draft' }] });
    expect(await readdir(join(dir, 'reviews'))).toEqual(['round-01']);

    const result = await cli('review', 'start', REF, '--frames', 'S03,S07@het-gio', '--json');
    expect(result.code, result.stderr).toBe(0);
    expect(result.out).toMatchObject({ project: REF, closed: [1], path: join(dir, 'reviews/round-02/round.json') });
    expect(result.out.round).toMatchObject({ round: 2, status: 'open', frames: ['S03', 'S07@het-gio'] });
    expect(ReviewRoundSchema.parse(await readJson(dir, 'reviews/round-02/round.json'))).toEqual(result.out.round);
    expect((await readJson(dir, 'reviews/round-01/round.json')).status).toBe('closed');
  });

  it('submit: ghi vào vòng open, verdict tính lại và báo verdictAdjusted; tên file giữ mã frame', async () => {
    const file = await writeReview('het-gio.json', review('S07@het-gio', 3, 'PASS'));
    const result = await cli('review', 'submit', REF, '--frame', 'S07@het-gio', '--file', file, '--json');
    expect(result.code, result.stderr).toBe(0);
    expect(result.out).toEqual({ project: REF, round: 1, frame: 'S07@het-gio', verdict: 'REVISE', verdictAdjusted: true, path: join(dir, 'reviews/round-01/frames/S07@het-gio.json') });
    expect(ReviewFrameSchema.parse(await readJson(dir, 'reviews/round-01/frames/S07@het-gio.json')).verdict).toBe('REVISE');
  });

  it('submit lỗi: sai schema 4 kèm issues, frame lệch 4, không phải JSON 4, file không có 3, vòng đóng 4, vòng không có 3', async () => {
    const before = await readText(dir, 'reviews/round-01/frames/S03.json');
    const bad = await writeReview('bad.json', { ...review('S03'), scores: { ...review('S03').scores, polish: 0 } });
    const invalid = await cli('review', 'submit', REF, '--frame', 'S03', '--file', bad, '--json');
    expect(invalid.code).toBe(4);
    expect(invalid.err.error).toMatchObject({ code: 'REVIEW_INVALID', issues: [{ path: 'scores.polish', message: expect.any(String) }] });
    expect(await readText(dir, 'reviews/round-01/frames/S03.json')).toBe(before);

    const other = await writeReview('s07.json', review('S07'));
    const mismatch = await cli('review', 'submit', REF, '--frame', 'S03', '--file', other);
    expect(mismatch.code).toBe(4);
    expect(mismatch.err.error).toMatchObject({ code: 'REVIEW_INVALID', issues: [{ path: 'frame' }] });

    const outside = await cli('review', 'submit', REF, '--frame', 'S01', '--file', await writeReview('s01.json', review('S01')));
    expect(outside.code).toBe(4);
    expect(outside.err.error.issues[0].path).toBe('frame');

    expect((await cli('review', 'submit', REF, '--frame', 'S03', '--file', await writeReview('x.json', '{"frame":'))).code).toBe(4);
    expect((await cli('review', 'submit', REF, '--frame', 'S03', '--file', join(home, 'khong-co.json'))).code).toBe(3);

    const good = await writeReview('s03.json', review('S03'));
    expect((await cli('review', 'submit', REF, '--frame', 'S03', '--file', good, '--round', '9')).code).toBe(3);
    expect((await cli('review', 'start', REF, '--frames', 'S03')).code).toBe(0);
    const closed = await cli('review', 'submit', REF, '--frame', 'S03', '--file', good, '--round', '1');
    expect(closed.code).toBe(4);
    expect(closed.err.error.code).toBe('ROUND_CLOSED');
    expect((await cli('review', 'submit', REF, '--frame', 'S03', '--file', good)).out).toMatchObject({ round: 2, verdict: 'PASS', verdictAdjusted: false });
  });

  it('snapshot: ảnh 2x mọi theme của từng frame vào reviews/round-01/snapshots; xoá .studio rồi ảnh vẫn còn', async () => {
    const result = await cli('review', 'snapshot', REF, '--json');
    expect(result.code, result.stderr).toBe(0);
    expect(result.out).toMatchObject({ project: REF, round: 1, errors: [] });
    expect(result.out.images.map((image: { frame: string; theme: string }) => `${image.frame}/${image.theme}`).sort()).toEqual([
      'S03/dark',
      'S03/light',
      'S07/dark',
      'S07/light',
      'S07@het-gio/dark',
      'S07@het-gio/light',
    ]);
    for (const image of result.out.images) {
      expect(image.path).toBe(join(dir, `reviews/round-01/snapshots/${image.frame}/${image.version}/${image.theme}@2x.png`));
    }
    // Server đã có ảnh trong .studio nên chỉ chép; cục bộ thì chụp bằng renderer giả.
    expect(new Set(result.out.images.map((image: { source: string }) => image.source))).toEqual(new Set([mode === 'server' ? 'cache' : 'render']));

    await rm(join(dir, '.studio'), { recursive: true, force: true });
    for (const image of result.out.images) expect((await readFile(image.path)).length).toBeGreaterThan(0);
  });
});
