import type { GateBlockedError } from '@studio/contract';

export type StudioErrorCode =
  | 'INVALID_NAME'
  | 'SLUG_CONFLICT'
  | 'WORKSPACE_NOT_FOUND'
  | 'PROJECT_NOT_FOUND'
  | 'FRAME_NOT_FOUND'
  | 'INVALID_THEME'
  | 'SNAPSHOT_NOT_FOUND'
  | 'COMMENT_NOT_FOUND'
  | 'COMMENT_FORBIDDEN'
  | 'REASON_REQUIRED'
  | 'SCREEN_NOT_FOUND'
  | 'SCREEN_EXISTS'
  | 'STATUS_FORBIDDEN'
  | 'GATE_BLOCKED'
  | 'ROUND_NOT_FOUND'
  | 'ROUND_CLOSED'
  | 'REVIEW_NOT_READY'
  | 'REVIEW_INVALID';

/**
 * Lỗi nghiệp vụ của core. `code` ổn định để server và CLI ánh xạ sang mã HTTP hay thông báo.
 * `detail` là dữ liệu kèm theo (ví dụ `issues`, `frames`) mà server và CLI trải vào body lỗi.
 */
export class StudioError extends Error {
  readonly code: StudioErrorCode;
  readonly detail: Record<string, unknown>;

  constructor(code: StudioErrorCode, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.name = 'StudioError';
    this.code = code;
    this.detail = detail;
  }
}

/** Cổng chặn từ chối chuyển `in-review`: `blocking` liệt kê từng vi phạm Chặn chưa miễn trừ (hoặc frame không kiểm được). */
export class GateBlockedStudioError extends StudioError {
  readonly blocking: GateBlockedError['blocking'];
  readonly counts: GateBlockedError['counts'];

  constructor(blocking: GateBlockedError['blocking']) {
    super('GATE_BLOCKED', `Còn ${blocking.length} lỗi Chặn chưa miễn trừ: ${blocking.slice(0, 3).map((item) => `${item.rule} ở ${item.frame}`).join(', ')}${blocking.length > 3 ? ', ...' : ''}`);
    this.name = 'GateBlockedStudioError';
    this.blocking = blocking;
    this.counts = {};
    for (const item of blocking) this.counts[item.theme] = (this.counts[item.theme] ?? 0) + 1;
  }
}
