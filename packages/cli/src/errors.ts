import { GateBlockedStudioError, StudioError, type StudioErrorCode } from '@studio/core';
import { TokenBuildError } from '@studio/tokens';
import { ZodError } from 'zod';

/** Mã thoát theo docs/04 mục 6: 1 sai cú pháp, 2 còn lỗi chặn, 3 không tìm thấy, 4 dữ liệu không hợp lệ hoặc bị cấm. */
export const EXIT_USAGE = 1;
export const EXIT_BLOCKED = 2;
export const EXIT_NOT_FOUND = 3;
export const EXIT_INVALID = 4;

export const EXIT_BY_CODE: Record<StudioErrorCode, number> = {
  INVALID_NAME: EXIT_INVALID,
  SLUG_CONFLICT: EXIT_INVALID,
  WORKSPACE_NOT_FOUND: EXIT_NOT_FOUND,
  PROJECT_NOT_FOUND: EXIT_NOT_FOUND,
  FRAME_NOT_FOUND: EXIT_NOT_FOUND,
  SNAPSHOT_NOT_FOUND: EXIT_NOT_FOUND,
  INVALID_THEME: EXIT_INVALID,
  COMMENT_NOT_FOUND: EXIT_NOT_FOUND,
  COMMENT_FORBIDDEN: EXIT_INVALID,
  REASON_REQUIRED: EXIT_INVALID,
  SCREEN_NOT_FOUND: EXIT_NOT_FOUND,
  SCREEN_EXISTS: EXIT_INVALID,
  STATUS_FORBIDDEN: EXIT_INVALID,
  GATE_BLOCKED: EXIT_BLOCKED,
  ROUND_NOT_FOUND: EXIT_NOT_FOUND,
  ROUND_CLOSED: EXIT_INVALID,
  REVIEW_NOT_READY: EXIT_INVALID,
  REVIEW_INVALID: EXIT_INVALID,
};

export const isStudioErrorCode = (code: unknown): code is StudioErrorCode => typeof code === 'string' && Object.hasOwn(EXIT_BY_CODE, code);

/** Lỗi của riêng CLI. `extra` được trải vào `error` của JSON ở stderr (ví dụ `issues`, `counts`). */
export class CliError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly exit: number,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'CliError';
  }
}

export interface Failure {
  code: string;
  message: string;
  exit: number;
  extra: Record<string, unknown>;
}

export const issuesOf = (issues: readonly { path: readonly PropertyKey[]; message: string }[]) =>
  issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }));

/** Lỗi bất kỳ → mã lỗi, thông báo, mã thoát. Lỗi lạ coi như lỗi nội bộ (mã 1). */
export function toFailure(error: unknown): Failure {
  if (error instanceof CliError) return { code: error.code, message: error.message, exit: error.exit, extra: error.extra };
  if (error instanceof GateBlockedStudioError) {
    return { code: error.code, message: error.message, exit: EXIT_BLOCKED, extra: { counts: error.counts, findings: error.blocking } };
  }
  if (error instanceof StudioError) return { code: error.code, message: error.message, exit: EXIT_BY_CODE[error.code], extra: error.detail };
  if (error instanceof TokenBuildError) return { code: 'INVALID_DATA', message: 'Token không hợp lệ', exit: EXIT_INVALID, extra: { issues: issuesOf(error.issues) } };
  if (error instanceof ZodError) return { code: 'INVALID_DATA', message: 'Dữ liệu không hợp lệ', exit: EXIT_INVALID, extra: { issues: issuesOf(error.issues) } };
  return { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error), exit: EXIT_USAGE, extra: {} };
}
