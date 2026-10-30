import { BadRequestException, Catch, StandardSchemaValidationPipe, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import { GateBlockedStudioError, StudioError, type StudioErrorCode } from '@studio/core';
import type { FastifyReply } from 'fastify';

const STATUS: Record<StudioErrorCode, number> = {
  INVALID_NAME: 400,
  INVALID_THEME: 400,
  SLUG_CONFLICT: 409,
  WORKSPACE_NOT_FOUND: 404,
  PROJECT_NOT_FOUND: 404,
  FRAME_NOT_FOUND: 404,
  SNAPSHOT_NOT_FOUND: 404,
  COMMENT_NOT_FOUND: 404,
  COMMENT_FORBIDDEN: 403,
  REASON_REQUIRED: 400,
  SCREEN_NOT_FOUND: 404,
  SCREEN_EXISTS: 409,
  STATUS_FORBIDDEN: 403,
  GATE_BLOCKED: 409,
  ROUND_NOT_FOUND: 404,
  ROUND_CLOSED: 409,
  REVIEW_NOT_READY: 409,
  REVIEW_INVALID: 400,
};

/** Lỗi nghiệp vụ của core → `{ statusCode, code, message }` với mã HTTP tương ứng, kèm `detail` của lỗi; `GATE_BLOCKED` kèm `counts` theo theme và `blocking`. */
@Catch(StudioError)
export class StudioErrorFilter implements ExceptionFilter<StudioError> {
  catch(error: StudioError, host: ArgumentsHost): void {
    const statusCode = STATUS[error.code];
    const detail = error instanceof GateBlockedStudioError ? { counts: error.counts, blocking: error.blocking } : error.detail;
    host.switchToHttp().getResponse<FastifyReply>().status(statusCode).send({ statusCode, code: error.code, message: error.message, ...detail });
  }
}

interface SchemaIssue {
  message: string;
  path?: readonly (PropertyKey | { key: PropertyKey })[];
}

const toIssues = (issues: readonly SchemaIssue[]) =>
  issues.map((issue) => ({
    path: (issue.path ?? []).map((segment) => (typeof segment === 'object' ? segment.key : segment)),
    message: issue.message,
  }));

/** Body, query hoặc param sai schema → 400 kèm `issues[].path`. */
export const httpValidationError = (issues: readonly SchemaIssue[]) =>
  new BadRequestException({ statusCode: 400, code: 'VALIDATION_FAILED', message: 'Dữ liệu không hợp lệ', issues: toIssues(issues) });

export const wsValidationError = (issues: readonly SchemaIssue[]) => new WsException({ code: 'VALIDATION_FAILED', issues: toIssues(issues) });

/** Pipe của REST: schema của contract (gắn qua `@Body({ schema })`) quyết định hợp lệ. Gắn bằng `@UsePipes` ở từng controller, vì pipe toàn cục sẽ chạy cả trên WS. */
export const httpValidationPipe = new StandardSchemaValidationPipe({ exceptionFactory: httpValidationError });
export const wsValidationPipe = new StandardSchemaValidationPipe({ exceptionFactory: wsValidationError });
