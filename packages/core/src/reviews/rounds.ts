import { mkdir, readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  ReviewFrameSchema,
  ReviewRoundSchema,
  computeVerdict,
  type Project,
  type RenderErrorRecord,
  type ReviewRound,
  type ReviewSnapshotImage,
  type Screen,
  type SnapshotReviewBody,
  type SnapshotReviewResponse,
  type StartReviewBody,
  type StartReviewResponse,
  type SubmitReviewBody,
  type SubmitReviewResponse,
} from '@studio/contract';
import { writeFileAtomic, writeJsonAtomic } from '../atomic-write.js';
import { StudioError } from '../errors.js';
import { computeFrameVersion, type FrameRecord } from '../frames.js';
import { readScreenFile, screenRel } from '../screen-files.js';
import { snapshotPath } from '../studio-core.js';
import { fileQueue } from '../write-queue.js';
import { reviewFrameRel, reviewSnapshotRel, roundOfDirName, roundRel } from './paths.js';

/** Ghi review không cần StudioCore: server và CLI khi server tắt dùng chung các hàm này. */

type Theme = Project['themes'][number];

export interface ReviewProject {
  /** `<workspace>/<project>`. */
  ref: string;
  dir: string;
  project: Project;
  frames: FrameRecord[];
  /** Bản hợp lệ gần nhất của một file JSON (index), dùng khi file trên đĩa không đọc được. */
  fallback?: <T>(rel: string) => T | undefined;
}

/** Ảnh 2x của frame ở một theme khi `.studio/` chưa có: chụp bằng renderer của bên gọi. */
export type CaptureSnapshot = (frame: FrameRecord, theme: Theme) => Promise<{ version: string; png: Uint8Array } | { error: RenderErrorRecord }>;

interface RoundEntry {
  number: number;
  /** Bản hợp lệ trên đĩa, không có thì bản của index; thư mục chưa có `round.json` hợp lệ thì không có. */
  round: ReviewRound | undefined;
}

const issue = (path: string, message: string) => ({ issues: [{ path, message }] });

async function readJson<T>(dir: string, rel: string, schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }): Promise<T | undefined> {
  try {
    const parsed = schema.safeParse(JSON.parse(await readFile(join(dir, rel), 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Mọi thư mục `reviews/round-NN/` theo số vòng tăng dần. Đọc từ đĩa để hai lệnh CLI liền nhau không thấy bản cũ của index. */
async function readRounds(ctx: ReviewProject): Promise<RoundEntry[]> {
  const entries = await readdir(join(ctx.dir, 'reviews'), { withFileTypes: true }).catch(() => []);
  const rounds: RoundEntry[] = [];
  for (const entry of entries) {
    const number = entry.isDirectory() ? roundOfDirName(entry.name) : undefined;
    if (number === undefined) continue;
    const rel = roundRel(number);
    rounds.push({ number, round: (await readJson(ctx.dir, rel, ReviewRoundSchema)) ?? ctx.fallback?.<ReviewRound>(rel) });
  }
  return rounds.sort((a, b) => a.number - b.number);
}

/** Vòng được hỏi, hoặc vòng `open` mới nhất. Không có vòng nào là 3; mọi vòng đã đóng là 4. */
function resolveRound(rounds: RoundEntry[], requested: number | undefined): RoundEntry & { round: ReviewRound } {
  const known = rounds.filter((entry): entry is RoundEntry & { round: ReviewRound } => entry.round !== undefined);
  if (requested !== undefined) {
    const found = known.find((entry) => entry.number === requested);
    if (!found) throw new StudioError('ROUND_NOT_FOUND', `Không có vòng review ${requested}`);
    return found;
  }
  const open = known.filter((entry) => entry.round.status === 'open').at(-1);
  if (open) return open;
  if (known.length === 0) throw new StudioError('ROUND_NOT_FOUND', 'Project chưa có vòng review nào, mở vòng bằng studio review start');
  throw new StudioError('ROUND_CLOSED', `Mọi vòng review đã đóng (mới nhất là vòng ${known.at(-1)?.number}), mở vòng mới bằng studio review start`);
}

/** Mọi lần ghi vào `reviews/` của một project chạy lần lượt trong tiến trình, để hai lệnh start cùng lúc không lấy trùng số vòng. */
const queued = <T>(ctx: ReviewProject, work: () => Promise<T>) => fileQueue.run(join(ctx.dir, 'reviews'), work);

/**
 * Mở vòng mới: số vòng lớn nhất + 1, quy tắc chung lấy từ vòng trước, đóng mọi vòng `open` cũ.
 * Frame không có là `FRAME_NOT_FOUND`; màn chưa `in-review` là `REVIEW_NOT_READY` kèm danh sách, và không ghi file nào.
 */
export function startReviewRound(ctx: ReviewProject, body: StartReviewBody, now = new Date()): Promise<StartReviewResponse> {
  return queued(ctx, async () => {
    const missing = body.frames.filter((id) => !ctx.frames.some((frame) => frame.id === id));
    if (missing.length > 0) throw new StudioError('FRAME_NOT_FOUND', `Không có frame ${missing.join(', ')} trong project`, { frames: missing });

    const statuses = await Promise.all(
      body.frames.map(async (id) => {
        const code = ctx.frames.find((frame) => frame.id === id)?.screen;
        const screen = code ? ((await readScreenFile(ctx.dir, code)) ?? ctx.fallback?.<Screen>(screenRel(code))) : undefined;
        return { frame: id, status: screen?.status ?? null };
      }),
    );
    const blocked = statuses.filter((entry) => entry.status !== 'in-review');
    if (blocked.length > 0) {
      const list = blocked.map((entry) => `${entry.frame} (${entry.status ?? 'không thuộc màn nào'})`).join(', ');
      throw new StudioError('REVIEW_NOT_READY', `Chỉ mở vòng cho frame có màn đang in-review: ${list}`, { frames: blocked });
    }

    const rounds = await readRounds(ctx);
    const number = Math.max(0, ...rounds.map((entry) => entry.number)) + 1;
    const previous = rounds.filter((entry) => entry.round).at(-1)?.round;
    const round = ReviewRoundSchema.parse({ schemaVersion: 1, round: number, status: 'open', startedAt: now.toISOString(), frames: body.frames, rules: previous?.rules ?? [] });
    const path = join(ctx.dir, roundRel(number));
    await mkdir(dirname(path), { recursive: true });
    await writeJsonAtomic(path, round);

    const closed: number[] = [];
    for (const entry of rounds) {
      if (entry.round?.status !== 'open') continue;
      await writeJsonAtomic(join(ctx.dir, roundRel(entry.number)), { ...entry.round, status: 'closed' });
      closed.push(entry.number);
    }
    return { project: ctx.ref, round, closed, path };
  });
}

/**
 * Ghi kết quả reviewer của `body.frame` vào vòng được hỏi (mặc định vòng `open` mới nhất). File sai schema, khác frame hay
 * frame không thuộc vòng là `REVIEW_INVALID` kèm `issues[{ path, message }]`; vòng đã đóng là `ROUND_CLOSED`.
 * Verdict luôn ghi theo `computeVerdict`; `verdictAdjusted` báo khi nó khác verdict trong file nộp.
 */
export function submitReviewFrame(ctx: ReviewProject, body: SubmitReviewBody): Promise<SubmitReviewResponse> {
  const parsed = ReviewFrameSchema.safeParse(body.review);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((item) => ({ path: item.path.map(String).join('.'), message: item.message }));
    throw new StudioError('REVIEW_INVALID', 'File review không hợp lệ', { issues });
  }
  const review = parsed.data;
  if (review.frame !== body.frame) {
    throw new StudioError('REVIEW_INVALID', `File review là của "${review.frame}", không phải "${body.frame}"`, issue('frame', `Khác frame được nộp "${body.frame}"`));
  }
  return queued(ctx, async () => {
    const entry = resolveRound(await readRounds(ctx), body.round);
    if (entry.round.status === 'closed') throw new StudioError('ROUND_CLOSED', `Vòng review ${entry.number} đã đóng`);
    if (!entry.round.frames.includes(body.frame)) {
      const message = `Frame "${body.frame}" không thuộc vòng ${entry.number} (${entry.round.frames.join(', ')})`;
      throw new StudioError('REVIEW_INVALID', message, issue('frame', message));
    }
    const verdict = computeVerdict(review.scores, review.fixes);
    const path = join(ctx.dir, reviewFrameRel(entry.number, body.frame));
    await mkdir(dirname(path), { recursive: true });
    await writeJsonAtomic(path, { ...review, verdict });
    return { project: ctx.ref, round: entry.number, frame: body.frame, verdict, verdictAdjusted: verdict !== review.verdict, path };
  });
}

/**
 * Chép ảnh 2x mọi theme của từng frame trong vòng (phiên bản hiện tại) vào `reviews/round-NN/snapshots/`, để so sánh về sau
 * không phụ thuộc `.studio/`. Chưa có ảnh trong `.studio/` thì chụp qua `capture`. Frame không chụp được nằm trong `errors`.
 */
export function snapshotReviewRound(ctx: ReviewProject, body: SnapshotReviewBody, capture: CaptureSnapshot): Promise<SnapshotReviewResponse> {
  return queued(ctx, async () => {
    const entry = resolveRound(await readRounds(ctx), body.round);
    const images: ReviewSnapshotImage[] = [];
    const errors: SnapshotReviewResponse['errors'] = [];
    for (const id of entry.round.frames) {
      const frame = ctx.frames.find((candidate) => candidate.id === id);
      for (const theme of ctx.project.themes) {
        if (!frame) {
          errors.push({ frame: id, theme, code: 'FRAME_NOT_FOUND', message: `Không có frame "${id}" trong project` });
          continue;
        }
        const current = await computeFrameVersion(ctx.dir, frame);
        const cached = current === null ? undefined : await readFile(snapshotPath(ctx.dir, id, current, theme, '2x')).catch(() => undefined);
        let image: { version: string; png: Uint8Array; source: ReviewSnapshotImage['source'] };
        if (current !== null && cached) {
          image = { version: current, png: cached, source: 'cache' };
        } else {
          const captured = await capture(frame, theme);
          if ('error' in captured) {
            errors.push({ frame: id, theme, code: captured.error.code, message: captured.error.message });
            continue;
          }
          image = { ...captured, source: 'render' };
        }
        const path = join(ctx.dir, reviewSnapshotRel(entry.number, id, image.version, theme));
        await mkdir(dirname(path), { recursive: true });
        await writeFileAtomic(path, image.png);
        images.push({ frame: id, version: image.version, theme, source: image.source, path });
      }
    }
    return { project: ctx.ref, round: entry.number, images, errors };
  });
}
