import { z } from 'zod';
import type { ResolvedAnchor } from './anchor.js';
import type { CheckCounts, ProjectFinding, WaivedFrameChecks, WaivedFinding } from './checks.js';
import { CommentAnchorSchema } from './comment.js';
import type { Comment } from './comment.js';
import type { Flows } from './flows.js';
import { ProjectSchema, ProjectSectionSchema, ThemesSchema } from './project.js';
import type { ReviewFix, ReviewFrame, ReviewRound } from './review.js';
import { DeviceId, FrameId, FrameVersion, NodeId, Platform, ProjectRef, RuleId, Slug, ThemeName, Ulid, uniqueArray, uniqueBy } from './primitives.js';
import { ScreenStatusSchema, type ScreenStatus } from './screen.js';

/** Hợp đồng REST/WS của server (docs/04 mục 5.3 và 5.4). */

const Name = z.string().trim().min(1);

export const CreateWorkspaceBodySchema = z.strictObject({ name: Name, slug: Slug.optional() });
export type CreateWorkspaceBody = z.infer<typeof CreateWorkspaceBodySchema>;

export const CreateProjectBodySchema = z.strictObject({
  name: Name,
  slug: Slug.optional(),
  platforms: uniqueArray(Platform, 'platforms').optional(),
  devices: uniqueArray(DeviceId, 'devices').optional(),
  defaultDevice: DeviceId.optional(),
  contentLanguage: ProjectSchema.shape.contentLanguage.optional(),
  themes: ThemesSchema.optional(),
  sections: uniqueBy(ProjectSectionSchema, (section) => section.id, 'sections[].id').optional(),
  coverFrame: FrameId.optional(),
});
export type CreateProjectBody = z.infer<typeof CreateProjectBodySchema>;

/** Đổi tên, ảnh bìa (`null` là bỏ ảnh bìa), lưu trữ. Không có trường nào thì sai. */
export const PatchProjectBodySchema = z
  .strictObject({
    name: Name.optional(),
    coverFrame: FrameId.nullable().optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Cần ít nhất một trường: name, coverFrame hoặc status');
export type PatchProjectBody = z.infer<typeof PatchProjectBodySchema>;

export const CreateCommentBodySchema = z.strictObject({ frame: FrameId, anchor: CommentAnchorSchema, body: Name });
export type CreateCommentBody = z.infer<typeof CreateCommentBodySchema>;

export const AddMessageBodySchema = z.strictObject({ body: Name });
export type AddMessageBody = z.infer<typeof AddMessageBodySchema>;

/** Đổi trạng thái thread. `reason` là lý do (bắt buộc ở server khi agent đặt `wontfix`). */
export const PatchCommentBodySchema = z.strictObject({
  status: z.enum(['open', 'fixed', 'closed', 'wontfix']),
  reason: Name.optional(),
});
export type PatchCommentBody = z.infer<typeof PatchCommentBodySchema>;

/** Đổi trạng thái màn (docs/03 mục 5). Sang `in-review` mà còn lỗi Chặn chưa miễn trừ thì server trả `GATE_BLOCKED`. */
export const FrameStatusBodySchema = z.strictObject({ status: ScreenStatusSchema });
export type FrameStatusBody = z.infer<typeof FrameStatusBodySchema>;

/** Thêm miễn trừ cho một vi phạm của frame trong URL. `by` và `at` do server đặt. `reason` rỗng thì server trả `REASON_REQUIRED`. */
export const AddWaiverBodySchema = z.strictObject({
  rule: RuleId,
  node: NodeId,
  reason: z.string(),
});
export type AddWaiverBody = z.infer<typeof AddWaiverBodySchema>;

const RoundNumber = z.number().int().positive();

/** Mở vòng review mới cho các frame đang `in-review` (chỉ CLI gọi). */
export const StartReviewBodySchema = z.strictObject({ frames: uniqueArray(FrameId, 'frames') });
export type StartReviewBody = z.infer<typeof StartReviewBodySchema>;

/** Ghi kết quả reviewer cho `frame`. `review` được core kiểm theo `ReviewFrameSchema`; bỏ `round` là vòng `open` mới nhất. */
export const SubmitReviewBodySchema = z.strictObject({ frame: FrameId, round: RoundNumber.optional(), review: z.unknown() });
export type SubmitReviewBody = z.infer<typeof SubmitReviewBodySchema>;

/** Chép ảnh 2x mọi theme của các frame trong vòng vào `reviews/round-NN/snapshots/`. Bỏ `round` là vòng `open` mới nhất. */
export const SnapshotReviewBodySchema = z.strictObject({ round: RoundNumber.optional() });
export type SnapshotReviewBody = z.infer<typeof SnapshotReviewBodySchema>;

export const WorkspaceParamsSchema = z.strictObject({ ws: Slug });
export const ProjectParamsSchema = z.strictObject({ ws: Slug, p: Slug });
export const FrameParamsSchema = z.strictObject({ ws: Slug, p: Slug, id: FrameId });

export const CommentParamsSchema = z.strictObject({ ws: Slug, p: Slug, id: Ulid });

export const SnapshotLevel = z.enum(['2x', '1x', '0.25x']);
export type SnapshotLevelName = z.infer<typeof SnapshotLevel>;
export const SnapshotParamsSchema = z.strictObject({ ws: Slug, p: Slug, frame: FrameId, version: FrameVersion, level: SnapshotLevel });

/** Theme mặc định (không có query) là theme đầu của `project.themes`. */
export const ThemeQuerySchema = z.strictObject({ theme: ThemeName.optional() });

/**
 * So ảnh 2x của `frame` ở phiên bản `a` (trước) và `b` (sau), cùng một theme app (`theme`, bỏ thì theme đầu của project).
 * `scheme` là theme của Studio, quyết định màu tô vùng khác (token `color.diff-fill`); bỏ thì sáng.
 */
export const CompareQuerySchema = z.strictObject({
  frame: FrameId,
  a: FrameVersion,
  b: FrameVersion,
  theme: ThemeName.optional(),
  scheme: z.enum(['light', 'dark']).optional(),
});
export type CompareQuery = z.infer<typeof CompareQuerySchema>;

/** Ảnh 2x của `frame` ở phiên bản `version` cho lớp phủ So sánh; tìm như `compare` (ảnh chốt của vòng trước, rồi `.studio`). */
export const CompareImageQuerySchema = z.strictObject({
  frame: FrameId,
  version: FrameVersion,
  theme: ThemeName.optional(),
});
export type CompareImageQuery = z.infer<typeof CompareImageQuerySchema>;

/** POST /api/lan (chỉ trên 127.0.0.1): bật xem qua LAN cho `project`; `host` là một IP trong `addresses` của GET hoặc `STUDIO_LAN_HOST`, bỏ thì server tự chọn. */
export const LanEnableBodySchema = z.strictObject({ project: ProjectRef, host: z.string().optional() });
export type LanEnableBody = z.infer<typeof LanEnableBodySchema>;

export interface LanOffResponse {
  enabled: false;
  /** Chỉ có ở GET: các IP LAN chọn được, tốt nhất trước. */
  addresses?: string[];
}

export interface LanOnResponse {
  enabled: true;
  /** `<workspace>/<slug>`. */
  project: string;
  host: string;
  /** `http://<host>:<port>/m/<ws>/<p>?t=<token>`. */
  url: string;
  /** QR của `url`: SVG đen trên trắng, có vùng trống, sinh ở server bằng lean-qr. */
  qrSvg: string;
  expiresAt: string;
  addresses?: string[];
}

export type LanStatusResponse = LanOffResponse | LanOnResponse;

/** GET /api/lan/prototype trên listener LAN (cần cookie phiên). */
export interface LanPrototypeResponse {
  project: { workspace: string; slug: string; name: string };
  startFrame: string | null;
  frames: { id: string; name: string }[];
  flows: unknown[];
  expiresAt: string;
  /** `http://<host>:<frame port>/__lan/<ws>/<p>/`. */
  frameBase: string;
}

/** Tin trên WS LAN `/api/lan/events`: frame của project đổi, hoặc LAN tắt (`off`) hay hết hạn (`expired`) ngay trước khi server đóng kết nối. */
export type LanSocketMessage =
  | { type: 'frame.changed'; frame: string; version: string }
  | { type: 'project.updated' }
  | { type: 'lan.closed'; reason: 'off' | 'expired' };

/** Client → server. `project` và `theme` là phần mở rộng so với docs 5.4: bỏ `project` thì áp cho mọi project có frame đó, bỏ `theme` thì giữ theme đang xem. */
export const ViewportVisibleSchema = z.strictObject({
  frames: z.array(FrameId),
  project: ProjectRef.optional(),
  theme: ThemeName.optional(),
});
export type ViewportVisible = z.infer<typeof ViewportVisibleSchema>;

/** Một vấn đề của file: `path` là đường dẫn trường trong file, nối bằng dấu chấm (rỗng là cả file). */
export interface FileError {
  file: string;
  path: string;
  message: string;
}

export interface RenderErrorRecord {
  code: 'FILE_MISSING' | 'RENDER_TIMEOUT' | 'RENDER_SCRIPT_ERROR' | 'RENDER_FAILED';
  file: string;
  message: string;
}

export interface WorkspaceSummary {
  slug: string;
  name: string;
  createdAt: string;
  projectCount: number;
}

export interface ProjectSummary {
  slug: string;
  name: string;
  status: 'active' | 'archived';
  platforms: string[];
  themes: string[];
  coverFrame?: string;
  screenCount: number;
  openComments: number;
  blockingErrors: number;
  updatedAt: string;
  /** Thư mục project trên đĩa. */
  path: string;
  /** Chưa từng đọc được `project.json`: chỉ có `slug`, `path` và `errors` là thật. */
  unreadable: boolean;
  errors: FileError[];
}

export interface CanvasFrame {
  id: string;
  kind: 'screen' | 'state' | 'system';
  name: string;
  file: string;
  section?: string;
  device: string;
  version: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Trạng thái của màn chứa frame (frame màn hình và frame trạng thái); frame Design System không có. */
  status?: ScreenStatus;
  error: RenderErrorRecord | null;
}

export interface CanvasSection {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasPage {
  id: 'design' | 'system';
  name: string;
  sections: CanvasSection[];
  frames: CanvasFrame[];
}

export interface CanvasResponse {
  project: string;
  /** Tên project (cho câu lệnh giao agent ở canvas trống). */
  name: string;
  /** Theme của dữ liệu trả về (kết quả render theo theme này). */
  theme: string;
  /** Mọi theme của project, theme đầu là mặc định. */
  themes: string[];
  pages: CanvasPage[];
  /** Luồng prototype trong `flows/flows.json`; file thiếu, hỏng hoặc sai schema thì mảng rỗng. */
  flows: Flows['flows'];
  errors: FileError[];
}

export type ChecksStatus = 'pending' | 'ready' | 'error';

export interface FrameChecksResponse {
  frame: string;
  version: string | null;
  theme: string;
  status: ChecksStatus;
  checks?: WaivedFrameChecks;
  error?: RenderErrorRecord;
}

/** Kết quả kiểm của một frame ở một theme trong phản hồi cả project. `counts` chỉ đếm vi phạm chưa miễn trừ; `ready` mới có `findings`. */
export interface ThemeChecksSummary {
  version: string | null;
  status: ChecksStatus;
  counts: CheckCounts;
  /** Lúc chạy xong lần kiểm này; chỉ có khi `ready`. */
  ranAt?: string;
  findings?: WaivedFinding[];
  error?: RenderErrorRecord;
}

export interface FrameChecksSummary {
  version: string | null;
  /** Theo theme của project. */
  themes: Record<string, ThemeChecksSummary>;
  /** Tổng chưa miễn trừ trên mọi theme. */
  counts: CheckCounts;
}

export interface ProjectChecksResponse {
  project: string;
  themes: string[];
  /** Theo mã frame. */
  frames: Record<string, FrameChecksSummary>;
}

/**
 * Kết quả kiểm xuyên màn (`studio check --project-wide`, docs/05 mục 1.8), chạy trên DOM của mọi frame màn hình ở theme đầu.
 * `errors` liệt kê frame không lấy được số đo; khi đó kết quả có thể thiếu.
 */
export interface ProjectWideChecksResponse {
  project: string;
  theme: string;
  ranAt: string;
  findings: ProjectFinding[];
  counts: CheckCounts;
  errors?: (RenderErrorRecord & { frame: string })[];
}

/** Mã lỗi của lệnh đổi trạng thái và thêm miễn trừ. Body lỗi luôn có `statusCode`, `code`, `message`. */
export type GateErrorCode = 'GATE_BLOCKED' | 'REASON_REQUIRED';

/** Lỗi Chặn chưa miễn trừ đang giữ frame lại: `blocking` liệt kê từng vi phạm để UI và CLI hiện ra. */
export interface GateBlockedError {
  statusCode: number;
  code: 'GATE_BLOCKED';
  message: string;
  /** Số vi phạm đang chặn theo từng theme (chỉ theme có vi phạm). */
  counts: Record<string, number>;
  blocking: { frame: string; rule: string; theme: string; node?: string; message: string }[];
}

/** Chụp một frame ở một theme cho CLI (`studio snap`): PNG 1x và 2x mã hoá base64. Frame lỗi render thì `status: "error"`. */
export interface SnapResponse {
  frame: string;
  version: string | null;
  theme: string;
  status: 'ready' | 'error';
  png?: { '1x': string; '2x': string };
  error?: RenderErrorRecord;
}

/** Vị trí ghim của một comment trong frame (toạ độ frame). `pending`: phiên bản hiện tại chưa có bản đồ node ở theme được hỏi. */
export interface CommentPin extends ResolvedAnchor {
  pending: boolean;
}

export interface CommentsResponse {
  comments: Comment[];
  /** Theo id comment. */
  pins: Record<string, CommentPin>;
}

/** Số fix theo mức rồi theo trạng thái. */
export type ReviewFixCounts = Record<ReviewFix['severity'], Record<ReviewFix['status'], number>>;

export interface ReviewRoundFrame {
  frame: string;
  /** Kết quả reviewer; `verdict` đã tính lại lúc đọc. Chưa nộp thì `null`. */
  review: ReviewFrame | null;
  fixes: ReviewFixCounts;
  /** Ảnh đã chốt trong `reviews/round-NN/snapshots/<frame>/<version>/`. */
  snapshots: { version: string; themes: string[] }[];
}

export interface ReviewRoundSummary {
  round: number;
  status: ReviewRound['status'];
  startedAt: string;
  rules: ReviewRound['rules'];
  frames: ReviewRoundFrame[];
}

export interface ReviewsResponse {
  project: string;
  /** Theo số vòng tăng dần. */
  rounds: ReviewRoundSummary[];
}

export interface StartReviewResponse {
  project: string;
  round: ReviewRound;
  /** Các vòng `open` cũ vừa được đóng. */
  closed: number[];
  /** Đường dẫn `round.json` vừa ghi. */
  path: string;
}

export interface SubmitReviewResponse {
  project: string;
  round: number;
  frame: string;
  verdict: ReviewFrame['verdict'];
  /** Verdict trong file nộp khác verdict tính lại: file đã ghi theo verdict tính lại. */
  verdictAdjusted: boolean;
  path: string;
}

export interface ReviewSnapshotImage {
  frame: string;
  version: string;
  theme: string;
  /** `cache`: chép từ `.studio/snapshots`; `render`: chưa có ảnh nên vừa chụp. */
  source: 'cache' | 'render';
  path: string;
}

/** Kết quả so sánh Khác biệt (pixelmatch, threshold 0.1). Hai ảnh khác kích thước thì so trên khung lớn hơn, phần đệm tính là khác. */
export interface CompareResponse {
  project: string;
  frame: string;
  a: string;
  b: string;
  /** Theme app đã so. */
  theme: string;
  width: number;
  height: number;
  changedPixels: number;
  totalPixels: number;
  /** `changedPixels / totalPixels * 100`, chưa làm tròn. */
  percent: number;
  /** Ảnh PNG cùng kích thước `width`×`height`: nền trong suốt, điểm ảnh khác tô màu diff. */
  diffUrl: string;
}

export interface SnapshotReviewResponse {
  project: string;
  round: number;
  images: ReviewSnapshotImage[];
  /** Frame hay theme không chụp được (ví dụ file HTML không còn); các ảnh khác vẫn được ghi. */
  errors: { frame: string; theme: string; code: string; message: string }[];
}
