import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { computeVerdict, type ReviewFixCounts, type ReviewFrame, type ReviewRound, type ReviewRoundFrame, type ReviewsResponse } from '@studio/contract';
import type { ProjectState } from '../project-state.js';
import { reviewFrameRel, reviewSnapshotsRel, roundOfRel } from './paths.js';

const SNAPSHOT_FILE = /^(.+)@2x\.png$/;

const subdirs = (path: string) => readdir(path, { withFileTypes: true }).then((entries) => entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(), () => []);

function countFixes(review: ReviewFrame | null): ReviewFixCounts {
  const counts: ReviewFixCounts = {
    blocker: { open: 0, fixed: 0, verified: 0 },
    should: { open: 0, fixed: 0, verified: 0 },
    polish: { open: 0, fixed: 0, verified: 0 },
  };
  for (const fix of review?.fixes ?? []) counts[fix.severity][fix.status] += 1;
  return counts;
}

/** Ảnh đã chốt của một frame trong vòng: mỗi phiên bản một mục, theme theo tên file `<theme>@2x.png`. */
async function snapshotsOf(dir: string, round: number, frame: string): Promise<ReviewRoundFrame['snapshots']> {
  const base = join(dir, reviewSnapshotsRel(round), frame);
  const snapshots: ReviewRoundFrame['snapshots'] = [];
  for (const version of await subdirs(base)) {
    const files = await readdir(join(base, version)).catch(() => []);
    const themes = files.flatMap((file) => SNAPSHOT_FILE.exec(file)?.[1] ?? []).sort();
    if (themes.length > 0) snapshots.push({ version, themes });
  }
  return snapshots;
}

/**
 * Mọi vòng review của project theo bản hợp lệ gần nhất trong index (file sai schema không làm mất vòng đã đọc được).
 * Verdict của từng frame tính lại lúc đọc bằng `computeVerdict`, không tin verdict trong file.
 */
export async function listReviews(state: ProjectState): Promise<ReviewsResponse> {
  const rounds = state
    .entries<ReviewRound>('reviews/')
    .filter(([rel]) => rel.endsWith('/round.json') && roundOfRel(rel) !== undefined)
    .map(([rel, round]) => ({ number: roundOfRel(rel) as number, round }))
    .sort((a, b) => a.number - b.number);

  const summaries: ReviewsResponse['rounds'] = [];
  for (const { number, round } of rounds) {
    const frames: ReviewRoundFrame[] = [];
    for (const frame of round.frames) {
      const stored = state.file<ReviewFrame>(reviewFrameRel(number, frame));
      const review = stored ? { ...stored, verdict: computeVerdict(stored.scores, stored.fixes) } : null;
      frames.push({ frame, review, fixes: countFixes(review), snapshots: await snapshotsOf(state.dir, number, frame) });
    }
    summaries.push({ round: number, status: round.status, startedAt: round.startedAt, rules: round.rules, frames });
  }
  return { project: state.ref, rounds: summaries };
}
