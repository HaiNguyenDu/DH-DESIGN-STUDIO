import { z } from 'zod';
import type { ResolvedAnchor } from './anchor.js';
import type { FrameChecks } from './checks.js';
import { CommentAnchorSchema } from './comment.js';
import type { Comment } from './comment.js';
import type { Flows } from './flows.js';
import { ProjectSchema, ProjectSectionSchema, ThemesSchema } from './project.js';
import { DeviceId, FrameId, FrameVersion, Platform, ProjectRef, Slug, ThemeName, Ulid, uniqueArray, uniqueBy } from './primitives.js';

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

export const WorkspaceParamsSchema = z.strictObject({ ws: Slug });
export const ProjectParamsSchema = z.strictObject({ ws: Slug, p: Slug });
export const FrameParamsSchema = z.strictObject({ ws: Slug, p: Slug, id: FrameId });

export const CommentParamsSchema = z.strictObject({ ws: Slug, p: Slug, id: Ulid });

export const SnapshotLevel = z.enum(['2x', '1x', '0.25x']);
export type SnapshotLevelName = z.infer<typeof SnapshotLevel>;
export const SnapshotParamsSchema = z.strictObject({ ws: Slug, p: Slug, frame: FrameId, version: FrameVersion, level: SnapshotLevel });

/** Theme mặc định (không có query) là theme đầu của `project.themes`. */
export const ThemeQuerySchema = z.strictObject({ theme: ThemeName.optional() });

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

export interface FrameChecksResponse {
  frame: string;
  version: string | null;
  theme: string;
  status: 'pending' | 'ready' | 'error';
  checks?: FrameChecks;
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
