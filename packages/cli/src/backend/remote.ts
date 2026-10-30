import type {
  FrameChecksResponse,
  GateBlockedError,
  CanvasResponse,
  ProjectWideChecksResponse,
  ScreenStatus,
  SnapResponse,
  SnapshotReviewBody,
  SnapshotReviewResponse,
  StartReviewBody,
  StartReviewResponse,
  SubmitReviewBody,
  SubmitReviewResponse,
} from '@studio/contract';
import { GateBlockedStudioError, StudioError } from '@studio/core';
import type { ServerInfo } from '@studio/core';
import { CliError, EXIT_INVALID, EXIT_USAGE, isStudioErrorCode, issuesOf } from '../errors.js';
import { createLimiter } from '../limit.js';
import type { ProjectRef } from '../args.js';
import { serverUrl } from './server.js';
import type { CheckOutcome, ProjectBackend, ProjectInfo, SnapOutcome, StatusResult, Theme } from './types.js';

/** Mỗi request kiểm hay chụp chiếm một việc của renderer; hàng đợi ưu tiên nằm ở server, đây chỉ tránh bắn hàng trăm request cùng lúc. */
const MAX_IN_FLIGHT = 8;
/** Server nhận biết agent qua header này, nên `approved` bị từ chối như ở chế độ cục bộ. */
const ACTOR_HEADER = 'agent:cli';

interface ErrorBody {
  code?: string;
  message?: string;
  issues?: { path: PropertyKey[]; message: string }[];
  blocking?: GateBlockedError['blocking'];
}

function serverError(status: number, body: ErrorBody): Error {
  const message = body.message ?? `Server trả mã ${status}`;
  if (body.code === 'GATE_BLOCKED' && Array.isArray(body.blocking)) return new GateBlockedStudioError(body.blocking);
  if (body.code === 'VALIDATION_FAILED') return new CliError('INVALID_DATA', message, EXIT_INVALID, { issues: issuesOf(body.issues ?? []) });
  if (isStudioErrorCode(body.code)) {
    // Phần còn lại của body lỗi (ví dụ `issues`, `frames`) là `detail` của lỗi core.
    const detail = Object.fromEntries(Object.entries(body).filter(([key]) => !['statusCode', 'code', 'message'].includes(key)));
    return new StudioError(body.code, message, detail);
  }
  return new CliError(body.code ?? 'SERVER_ERROR', message, EXIT_USAGE);
}

/** Chế độ server đang chạy: kiểm, chụp và đổi trạng thái qua REST, dùng chung renderer của server. */
export class RemoteBackend implements ProjectBackend {
  readonly mode = 'server';
  readonly #base: string;
  readonly #limit = createLimiter(MAX_IN_FLIGHT);

  constructor(
    server: ServerInfo,
    private readonly ref: ProjectRef,
  ) {
    this.#base = `${serverUrl(server)}/api/projects/${ref.workspace}/${ref.slug}`;
  }

  async info(): Promise<ProjectInfo> {
    const canvas = await this.#call<CanvasResponse>('GET', '/canvas');
    return { ref: canvas.project, themes: canvas.themes as Theme[], frames: canvas.pages.flatMap((page) => page.frames.map((frame) => frame.id)) };
  }

  async check(frame: string, theme: Theme): Promise<CheckOutcome> {
    const [result] = await this.#limit(() => this.#call<FrameChecksResponse[]>('POST', `/frames/${encodeURIComponent(frame)}/checks/run?theme=${theme}`));
    if (result?.status === 'ready' && result.checks) return { status: 'ready', checks: result.checks };
    return { status: 'error', error: result?.error ?? { code: 'RENDER_FAILED', file: frame, message: 'Server chưa có kết quả kiểm cho frame này' } };
  }

  async snap(frame: string, theme: Theme): Promise<SnapOutcome> {
    const result = await this.#limit(() => this.#call<SnapResponse>('POST', `/frames/${encodeURIComponent(frame)}/snap?theme=${theme}`));
    if (result.status === 'ready' && result.png && result.version) {
      return { status: 'ready', version: result.version, png1x: Buffer.from(result.png['1x'], 'base64'), png2x: Buffer.from(result.png['2x'], 'base64') };
    }
    return { status: 'error', error: result.error ?? { code: 'RENDER_FAILED', file: frame, message: 'Server không trả ảnh chụp' } };
  }

  checkProjectWide(): Promise<ProjectWideChecksResponse> {
    return this.#call<ProjectWideChecksResponse>('GET', '/checks/project-wide');
  }

  setStatus(frame: string, status: ScreenStatus): Promise<StatusResult> {
    return this.#call<StatusResult>('POST', `/frames/${encodeURIComponent(frame)}/status`, { status });
  }

  startReview(body: StartReviewBody): Promise<StartReviewResponse> {
    return this.#call<StartReviewResponse>('POST', '/reviews/start', body);
  }

  submitReview(body: SubmitReviewBody): Promise<SubmitReviewResponse> {
    return this.#call<SubmitReviewResponse>('POST', '/reviews/submit', body);
  }

  snapshotReview(body: SnapshotReviewBody): Promise<SnapshotReviewResponse> {
    return this.#call<SnapshotReviewResponse>('POST', '/reviews/snapshot', body);
  }

  async close(): Promise<void> {}

  async #call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.#base}${path}`, {
      method,
      headers: { 'x-studio-actor': ACTOR_HEADER, ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      if (response.ok) throw new CliError('SERVER_ERROR', 'Server trả dữ liệu không phải JSON', EXIT_USAGE);
    }
    if (!response.ok) throw serverError(response.status, (json ?? {}) as ErrorBody);
    return json as T;
  }
}
