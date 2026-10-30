import type {
  AddWaiverBody,
  CanvasResponse,
  Comment,
  CommentsResponse,
  CompareResponse,
  CreateCommentBody,
  CreateProjectBody,
  CreateWorkspaceBody,
  PatchCommentBody,
  PatchProjectBody,
  Project,
  ProjectChecksResponse,
  ProjectSummary,
  ProjectWideChecksResponse,
  FrameChecksResponse,
  ReviewsResponse,
  GateBlockedError,
  Screen,
  ScreenStatus,
  SnapshotLevelName,
  Workspace,
  WorkspaceSummary,
} from '@studio/contract';

export interface ApiIssue {
  path: Array<string | number>;
  message: string;
}

/** Lỗi từ server: `code` là mã nghiệp vụ (SLUG_CONFLICT, ...), `issues` có khi body sai schema, `gate` có khi `GATE_BLOCKED`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues: ApiIssue[] = [],
    readonly gate?: Pick<GateBlockedError, 'counts' | 'blocking'>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { code?: string; message?: string; issues?: ApiIssue[] } & Partial<GateBlockedError>;
    const gate = payload.code === 'GATE_BLOCKED' && payload.counts && payload.blocking ? { counts: payload.counts, blocking: payload.blocking } : undefined;
    throw new ApiError(response.status, payload.code ?? 'HTTP_ERROR', payload.message ?? response.statusText, payload.issues, gate);
  }
  return (await response.json()) as T;
}

const enc = encodeURIComponent;

export const api = {
  listWorkspaces: () => request<WorkspaceSummary[]>('GET', '/api/workspaces'),
  createWorkspace: (body: CreateWorkspaceBody) => request<Workspace>('POST', '/api/workspaces', body),
  listProjects: (ws: string) => request<ProjectSummary[]>('GET', `/api/workspaces/${enc(ws)}/projects`),
  createProject: (ws: string, body: CreateProjectBody) => request<Project>('POST', `/api/workspaces/${enc(ws)}/projects`, body),
  patchProject: (ws: string, project: string, body: PatchProjectBody) => request<Project>('PATCH', `/api/projects/${enc(ws)}/${enc(project)}`, body),
  getCanvas: (ws: string, project: string, theme?: string) =>
    request<CanvasResponse>('GET', `/api/projects/${enc(ws)}/${enc(project)}/canvas${theme ? `?theme=${theme}` : ''}`),
  /** Kết quả kiểm của mọi frame ở mọi theme (vi phạm kèm trạng thái miễn trừ, số đếm chưa miễn trừ). */
  getChecks: (ws: string, project: string) => request<ProjectChecksResponse>('GET', `/api/projects/${enc(ws)}/${enc(project)}/checks`),
  /** Kiểm xuyên màn C-XF-01 đến C-XF-04 ở theme đầu; frame chưa có số đo thì server vẽ trước khi trả. */
  getProjectWideChecks: (ws: string, project: string) => request<ProjectWideChecksResponse>('GET', `/api/projects/${enc(ws)}/${enc(project)}/checks/project-wide`),
  /** Mọi vòng review của project theo số vòng tăng dần; verdict đã tính lại. */
  listReviews: (ws: string, project: string) => request<ReviewsResponse>('GET', `/api/projects/${enc(ws)}/${enc(project)}/reviews`),
  /** Kiểu Khác biệt: % điểm ảnh khác giữa `a` và `b` ở theme app `theme`; ảnh diff tô màu theo theme Studio `scheme`. */
  compare: (ws: string, project: string, query: { frame: string; a: string; b: string; theme: string; scheme: 'light' | 'dark' }) =>
    request<CompareResponse>('GET', `/api/projects/${enc(ws)}/${enc(project)}/compare?${new URLSearchParams(query)}`),
  /** Chạy lại bộ kiểm của một frame (mọi theme, hoặc một theme); trả kết quả từng theme. */
  runChecks: (ws: string, project: string, frame: string) =>
    request<FrameChecksResponse[]>('POST', `/api/projects/${enc(ws)}/${enc(project)}/frames/${enc(frame)}/checks/run`),
  /** Đổi trạng thái của màn chứa frame. Sang `in-review` mà còn lỗi Chặn chưa miễn trừ thì ném `ApiError` 409 `GATE_BLOCKED` kèm `gate`. */
  setFrameStatus: (ws: string, project: string, frame: string, status: ScreenStatus) =>
    request<{ frame: string; status: ScreenStatus; updatedAt: string }>('POST', `/api/projects/${enc(ws)}/${enc(project)}/frames/${enc(frame)}/status`, { status }),
  /** Miễn trừ một vi phạm Chặn của frame; `reason` rỗng thì server trả 400 `REASON_REQUIRED`. */
  addWaiver: (ws: string, project: string, frame: string, body: AddWaiverBody) =>
    request<Screen['waivers'][number]>('POST', `/api/projects/${enc(ws)}/${enc(project)}/frames/${enc(frame)}/waivers`, body),
  /** Góp ý của project kèm vị trí ghim tính trên bản đồ node của `theme`. */
  listComments: (ws: string, project: string, theme?: string) =>
    request<CommentsResponse>('GET', `/api/projects/${enc(ws)}/${enc(project)}/comments${theme ? `?theme=${theme}` : ''}`),
  createComment: (ws: string, project: string, body: CreateCommentBody) => request<Comment>('POST', `/api/projects/${enc(ws)}/${enc(project)}/comments`, body),
  addCommentMessage: (ws: string, project: string, id: string, body: string) =>
    request<Comment>('POST', `/api/projects/${enc(ws)}/${enc(project)}/comments/${enc(id)}/messages`, { body }),
  setCommentStatus: (ws: string, project: string, id: string, body: PatchCommentBody) =>
    request<Comment>('PATCH', `/api/projects/${enc(ws)}/${enc(project)}/comments/${enc(id)}`, body),
};

/** Ảnh chụp của (frame, phiên bản, theme) ở mức `level` (mặc định 2x). */
export const snapshotUrl = (ws: string, project: string, frame: string, version: string, theme: string, level: SnapshotLevelName = '2x'): string =>
  `/snapshots/${enc(ws)}/${enc(project)}/${enc(frame)}/${version}/${level}?theme=${theme}`;

/** Ảnh 2x của một phiên bản cho lớp phủ So sánh (ảnh chốt của vòng review, rồi ảnh trong `.studio`). */
export const compareImageUrl = (ws: string, project: string, frame: string, version: string, theme: string): string =>
  `/api/projects/${enc(ws)}/${enc(project)}/compare/image?${new URLSearchParams({ frame, version, theme })}`;
