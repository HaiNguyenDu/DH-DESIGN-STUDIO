import { execFile } from 'node:child_process';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { API_PORT, E2E_HOME, REPO, SAMPLE } from './env.js';

const run = promisify(execFile);
const api = `http://127.0.0.1:${API_PORT}`;

export async function request<T>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T }> {
  const response = await fetch(`${api}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, json: (await response.json()) as T };
}

export const projectDir = (workspace: string, project: string) => join(E2E_HOME, 'workspaces', workspace, 'projects', project);

export async function ensureWorkspace(slug: string, name: string): Promise<void> {
  const existing = await request<Array<{ slug: string }>>('GET', '/api/workspaces');
  if (!existing.json.some((workspace) => workspace.slug === slug)) await request('POST', '/api/workspaces', { name, slug });
}

/** Chép sample-project vào workspace và chờ server thấy đủ frame. */
export async function seedSample(workspace: string, project: string): Promise<void> {
  await cp(SAMPLE, projectDir(workspace, project), { recursive: true });
  await waitFor(async () => {
    const canvas = await request<{ pages: Array<{ frames: unknown[] }> }>('GET', `/api/projects/${workspace}/${project}/canvas`);
    return canvas.status === 200 && canvas.json.pages.some((page) => page.frames.length > 0);
  });
}

/** Chờ mọi frame của project có ảnh chụp ở theme đầu (renderer thật mất vài giây). */
export async function waitForSnapshots(workspace: string, project: string, theme?: string): Promise<void> {
  await waitFor(
    async () => {
      const canvas = await request<{ pages: Array<{ frames: Array<{ id: string; version: string | null; error: unknown }> }> }>('GET', `/api/projects/${workspace}/${project}/canvas${theme ? `?theme=${theme}` : ''}`);
      const frames = canvas.json.pages.flatMap((page) => page.frames);
      const checks = await Promise.all(
        frames.map(async (frame) => {
          if (frame.error) return true;
          const response = await fetch(`${api}/snapshots/${workspace}/${project}/${encodeURIComponent(frame.id)}/${frame.version}/2x${theme ? `?theme=${theme}` : ''}`);
          return response.ok;
        }),
      );
      return frames.length > 0 && checks.every(Boolean);
    },
    { timeoutMs: 90_000 },
  );
}

export async function waitFor(probe: () => Promise<boolean>, { timeoutMs = 20_000, intervalMs = 100 } = {}): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await probe())) {
    if (Date.now() > deadline) throw new Error(`Hết ${timeoutMs} ms chờ điều kiện`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/** Chạy CLI `studio` thật với STUDIO_HOME của e2e (project do agent tạo từ ngoài). */
export async function cli(args: string[]): Promise<{ stdout: string }> {
  return run('node', [join(REPO, 'packages/cli/dist/bin.js'), ...args], { env: { ...process.env, STUDIO_HOME: E2E_HOME } });
}

export async function writeProjectFile(workspace: string, project: string, rel: string, content: string): Promise<void> {
  const target = join(projectDir(workspace, project), rel);
  await mkdir(join(target, '..'), { recursive: true });
  await writeFile(target, content);
}
