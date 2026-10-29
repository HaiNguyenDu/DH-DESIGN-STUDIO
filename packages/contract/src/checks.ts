import { z } from 'zod';
import { FrameId, FrameVersion, IsoDateTime, NodeId, SchemaVersion, ThemeName } from './primitives.js';

/** Mức của luật kiểm (docs/05 mục 1): Chặn, Nên sửa, Gợi ý. */
export const CheckSeverity = z.enum(['block', 'should', 'hint']);

export const CheckFindingSchema = z.strictObject({
  rule: z.string().regex(/^C-[A-Z]+-\d{2}$/, 'Mã luật dạng C-TOK-04'),
  severity: CheckSeverity,
  node: NodeId.optional(),
  rect: z.strictObject({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).optional(),
  measured: z.json().optional(),
  expected: z.json().optional(),
  message: z.string().min(1),
  fix: z.string().min(1).optional(),
});
export type CheckFinding = z.infer<typeof CheckFindingSchema>;

export const CheckCountsSchema = z.strictObject({
  block: z.number().int().nonnegative(),
  should: z.number().int().nonnegative(),
  hint: z.number().int().nonnegative(),
});
export type CheckCounts = z.infer<typeof CheckCountsSchema>;

/** Kết quả kiểm một frame ở một (phiên bản, theme). Ghi ở `.studio/checks/<frame>/<phiên bản>/<theme>.json`. */
export const FrameChecksSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  frame: FrameId,
  version: FrameVersion,
  theme: ThemeName,
  ranAt: IsoDateTime,
  findings: z.array(CheckFindingSchema),
  counts: CheckCountsSchema,
});
export type FrameChecks = z.infer<typeof FrameChecksSchema>;
