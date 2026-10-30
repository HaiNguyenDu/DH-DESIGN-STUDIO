import type { CheckCounts } from './checks.js';
import type { FileError, RenderErrorRecord, SnapshotLevelName } from './api.js';

/** Sự kiện server → client (docs/04 mục 5.4). Mọi payload mang `project` dạng `<workspace>/<slug>` để client biết thuộc project nào. */
export interface ServerEventMap {
  'project.created': { project: string; name: string };
  'project.updated': { project: string };
  /** `errors` là toàn bộ lỗi hiện tại của project; mảng rỗng là mọi lỗi đã được sửa. */
  'project.error': { project: string; errors: FileError[] };
  'frame.changed': { project: string; id: string; version: string };
  'frame.snapshot': { project: string; id: string; version: string; theme: string; levels: SnapshotLevelName[] };
  'frame.checks': { project: string; id: string; version: string; theme: string; counts: CheckCounts };
  /** Phần mở rộng so với docs 5.4: frame render lỗi (chỉ frame đó). */
  'frame.error': { project: string; id: string; version: string | null; theme: string } & Pick<RenderErrorRecord, 'code' | 'file' | 'message'>;
  'comment.created': { project: string; id: string };
  'comment.updated': { project: string; id: string };
  /** Có file trong `reviews/round-NN/` đổi (kể cả ảnh chốt). */
  'review.updated': { project: string; round: number };
  'server.busy': { queue: number };
}
export type ServerEventName = keyof ServerEventMap;

export type ServerEvent = { [K in ServerEventName]: { event: K; data: ServerEventMap[K] } }[ServerEventName];
