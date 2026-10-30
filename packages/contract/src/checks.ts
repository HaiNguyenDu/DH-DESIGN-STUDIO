import { z } from 'zod';
import { FrameId, FrameVersion, IsoDateTime, NodeId, RuleId, SchemaVersion, ThemeName } from './primitives.js';
import { WaiverSchema } from './screen.js';

/** Mức của luật kiểm (docs/05 mục 1): Chặn, Nên sửa, Gợi ý. */
export const CheckSeverity = z.enum(['block', 'should', 'hint']);

export const CheckFindingSchema = z.strictObject({
  rule: RuleId,
  severity: CheckSeverity,
  /** Theme đã chạy ra vi phạm này (cùng giá trị với `theme` của file kết quả chứa nó). */
  theme: ThemeName,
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
  /** Băm đầu vào của luật ngoài phiên bản frame (fixtures, glossary, SOURCES, danh sách frame, states). Core ghi khi lưu; khác giá trị hiện tại thì kết quả hết hiệu lực. */
  inputs: z.string().optional(),
});
export type FrameChecks = z.infer<typeof FrameChecksSchema>;

/** Vi phạm kèm trạng thái miễn trừ theo (luật, frame, node) trong `screen.json`; `waiver` là bản ghi khớp. Chỉ có ở phản hồi của server, không ghi vào file kết quả. */
export const WaivedFindingSchema = CheckFindingSchema.extend({ waived: z.boolean(), waiver: WaiverSchema.optional() });
export type WaivedFinding = z.infer<typeof WaivedFindingSchema>;

/** Kết quả kiểm trả về cho client: như `FrameChecks` nhưng mỗi vi phạm biết mình đã được miễn trừ hay chưa. */
export const WaivedFrameChecksSchema = FrameChecksSchema.extend({ findings: z.array(WaivedFindingSchema) });
export type WaivedFrameChecks = z.infer<typeof WaivedFrameChecksSchema>;
