import type { RenderErrorRecord, ScreenStatus, WaivedFrameChecks } from '@studio/contract';

export type Theme = 'light' | 'dark';

export interface ProjectInfo {
  /** `<workspace>/<project>`. */
  ref: string;
  themes: Theme[];
  /** Mã mọi frame của project, theo thứ tự của canvas. */
  frames: string[];
}

export type CheckOutcome = { status: 'ready'; checks: WaivedFrameChecks } | { status: 'error'; error: RenderErrorRecord };

export type SnapOutcome = { status: 'ready'; version: string; png1x: Uint8Array; png2x: Uint8Array } | { status: 'error'; error: RenderErrorRecord };

export interface StatusResult {
  frame: string;
  status: ScreenStatus;
  updatedAt: string;
}

/**
 * Hai cách chạy cùng một việc: `local` gọi thẳng renderer và bộ kiểm khi server tắt, `server` gọi REST của server đang chạy
 * để dùng chung renderer (không mở Chromium thứ hai). Lệnh không cần biết đang ở chế độ nào.
 */
export interface ProjectBackend {
  readonly mode: 'local' | 'server';
  /** Ném `WORKSPACE_NOT_FOUND` hoặc `PROJECT_NOT_FOUND` khi không có project. */
  info(): Promise<ProjectInfo>;
  check(frame: string, theme: Theme): Promise<CheckOutcome>;
  snap(frame: string, theme: Theme): Promise<SnapOutcome>;
  /** Sang `in-review` phải qua cổng chặn: còn lỗi Chặn chưa miễn trừ thì ném `GateBlockedStudioError`. */
  setStatus(frame: string, status: ScreenStatus): Promise<StatusResult>;
  close(): Promise<void>;
}
