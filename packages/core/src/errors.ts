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
  | 'REASON_REQUIRED';

/** Lỗi nghiệp vụ của core. `code` ổn định để server và CLI ánh xạ sang mã HTTP hay thông báo. */
export class StudioError extends Error {
  readonly code: StudioErrorCode;

  constructor(code: StudioErrorCode, message: string) {
    super(message);
    this.name = 'StudioError';
    this.code = code;
  }
}
