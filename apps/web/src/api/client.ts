import type {
  CanvasResponse,
  CreateProjectBody,
  CreateWorkspaceBody,
  PatchProjectBody,
  Project,
  ProjectSummary,
  Workspace,
  WorkspaceSummary,
} from '@studio/contract';

export interface ApiIssue {
  path: Array<string | number>;
  message: string;
}

/** Lỗi từ server: `code` là mã nghiệp vụ (SLUG_CONFLICT, ...), `issues` có khi body sai schema. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues: ApiIssue[] = [],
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
    const payload = (await response.json().catch(() => ({}))) as { code?: string; message?: string; issues?: ApiIssue[] };
    throw new ApiError(response.status, payload.code ?? 'HTTP_ERROR', payload.message ?? response.statusText, payload.issues);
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
};

/** Ảnh chụp 2× của (frame, phiên bản, theme). */
export const snapshotUrl = (ws: string, project: string, frame: string, version: string, theme: string): string =>
  `/snapshots/${enc(ws)}/${enc(project)}/${enc(frame)}/${version}/2x?theme=${theme}`;
