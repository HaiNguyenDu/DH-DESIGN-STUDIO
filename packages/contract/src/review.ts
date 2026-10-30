import { z } from 'zod';
import { FrameId, FrameVersion, IsoDateTime, NodeId, SchemaVersion, uniqueArray, uniqueBy } from './primitives.js';

export const ReviewRuleSchema = z.strictObject({
  id: z.string().regex(/^R\d+$/, 'Mã quy tắc dạng R1'),
  text: z.string().min(1),
  scope: z.string().min(1),
});

export const ReviewRoundSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  round: z.number().int().positive(),
  status: z.enum(['open', 'closed']),
  startedAt: IsoDateTime,
  frames: uniqueArray(FrameId, 'frames'),
  rules: uniqueBy(ReviewRuleSchema, (rule) => rule.id, 'rules[].id'),
});
export type ReviewRound = z.infer<typeof ReviewRoundSchema>;

const Score = z.number().int().min(1).max(5);

export const ReviewScoresSchema = z.strictObject({
  hierarchy: Score,
  layout: Score,
  consistency: Score,
  antiAi: Score,
  specUx: Score,
  accessibility: Score,
  realism: Score,
  polish: Score,
});

export const ReviewFixSchema = z.strictObject({
  id: z.string().regex(/^F\d+$/, 'Mã fix dạng F1'),
  severity: z.enum(['blocker', 'should', 'polish']),
  node: NodeId,
  problem: z.string().min(1),
  proposal: z.string().min(1),
  status: z.enum(['open', 'fixed', 'verified']),
});

export const ReviewFrameSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  frame: FrameId,
  frameVersion: FrameVersion,
  reviewer: z.string().min(1),
  scores: ReviewScoresSchema,
  verdict: z.enum(['PASS', 'REVISE']),
  fixes: uniqueBy(ReviewFixSchema, (fix) => fix.id, 'fixes[].id'),
  notes: z.string().optional(),
});
export type ReviewFrame = z.infer<typeof ReviewFrameSchema>;

export type ReviewScores = z.infer<typeof ReviewScoresSchema>;
export type ReviewFix = z.infer<typeof ReviewFixSchema>;
export type ReviewVerdict = ReviewFrame['verdict'];

/** Verdict tính lại được (docs/05 mục 3): `PASS` khi mọi điểm ≥ 4 và không còn fix `blocker` ở trạng thái `open`; còn lại `REVISE`. */
export const computeVerdict = (scores: ReviewScores, fixes: readonly Pick<ReviewFix, 'severity' | 'status'>[]): ReviewVerdict =>
  Object.values(scores).every((score) => score >= 4) && !fixes.some((fix) => fix.severity === 'blocker' && fix.status === 'open') ? 'PASS' : 'REVISE';
