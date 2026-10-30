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

/**
 * Số đo xuyên màn của một frame ở theme đầu, renderer lấy từ DOM đã render (docs/05 mục 1.8).
 * Ghi ở `.studio/facts/<frame>/<phiên bản>/<theme>.json`.
 */
export const FrameFactsSchema = z.strictObject({
  schemaVersion: SchemaVersion,
  frame: FrameId,
  version: FrameVersion,
  theme: ThemeName,
  /** Phần tử `data-fixture` nhìn thấy và chữ của nó (đã gộp khoảng trắng, không gồm chữ của `.icon`). */
  fixtures: z.array(z.strictObject({ key: z.string(), text: z.string(), node: NodeId.optional() })),
  /** Phần tử `data-role` nhìn thấy. */
  roles: z.array(
    z.strictObject({
      role: z.string(),
      node: NodeId.optional(),
      height: z.number(),
      /** Bốn góc theo px: trên trái, trên phải, dưới phải, dưới trái. */
      radius: z.array(z.number()).length(4),
      color: z.string(),
      background: z.string().nullable(),
      border: z.string().nullable(),
      /** Đang ở trạng thái riêng (chọn, bật, tắt...): màu và kích thước khác là có chủ ý. */
      stateful: z.boolean(),
    }),
  ),
  /** Giá trị `data-nav` của mọi phần tử. */
  navs: z.array(z.string()),
  /** Khối `data-role` có `data-role` con: cấu trúc cây role và khối cha gần nhất (chỉ số trong mảng này). */
  blocks: z.array(
    z.strictObject({
      tree: z.string(),
      node: NodeId.optional(),
      /** Số phần tử `data-role` trong cây, gồm cả gốc. */
      size: z.number().int().positive(),
      /** Có phần tử bấm được (nút, link, ô nhập, `data-nav`) ở gốc hoặc bên trong. */
      interactive: z.boolean(),
      parent: z.number().int().nonnegative().nullable(),
    }),
  ),
});
export type FrameFacts = z.infer<typeof FrameFactsSchema>;

/** Vi phạm xuyên màn (C-XF-01 đến C-XF-04): gắn với nhiều frame thay vì một frame và một theme. */
export const ProjectFindingSchema = z.strictObject({
  rule: RuleId,
  severity: CheckSeverity,
  frames: z.array(FrameId).min(1),
  node: NodeId.optional(),
  message: z.string().min(1),
  measured: z.json().optional(),
  expected: z.json().optional(),
});
export type ProjectFinding = z.infer<typeof ProjectFindingSchema>;
