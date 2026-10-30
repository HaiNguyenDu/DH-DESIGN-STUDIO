import { execFile } from 'node:child_process';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, type Page } from '@playwright/test';
import type { ProjectChecksResponse } from '@studio/contract';
import { resetProject } from './comments.js';
import { API_PORT, E2E_HOME, REPO, WS } from './env.js';
import { ensureWorkspace, projectDir, request, waitFor } from './studio.js';

const run = promisify(execFile);
const FIXTURES = join(REPO, 'packages/checks/fixtures');

/** Màn S03 của project mẫu kiểm: 2 lỗi Chặn ở Sáng (`S03.a`, `S03.b`) và 1 ở Tối (`S03.c`), đều là C-A11Y-01. */
const S03_HTML = (base: string): string =>
  base
    .replace(/S01/g, 'S03')
    .replace('data-nav="S02"', 'data-nav="S01"')
    .replace(
      /:root\[data-theme="dark"\] \.sample-dim \{[^}]*\}/,
      ':root[data-theme="light"] .bad-light { color: var(--color-neutral-100); }\n:root[data-theme="dark"] .bad-dark { color: var(--color-neutral-800); }',
    )
    .replace(
      /<p class="t-body sample-dim" data-node="S03.intro">[^<]*<\/p>/,
      [
        '<p class="t-body bad-light" data-node="S03.a">Hôm nay bạn đã học được 412 câu.</p>',
        '<p class="t-body bad-light" data-node="S03.b">Còn 38 câu nữa là xong chương này.</p>',
        '<p class="t-body bad-dark" data-node="S03.c">Chúc bạn một buổi học vui vẻ.</p>',
      ].join('\n        '),
    );

/**
 * Project nhỏ có lỗi xác định (không phụ thuộc font của máy, khác sample-project):
 * S01 chỉ lỗi ở Tối (C-A11Y-01 `S01.intro`), S02 sạch, S03 có 2 lỗi ở Sáng và 1 ở Tối. Cả ba màn `draft`.
 */
export async function seedChecksProject(project: string): Promise<void> {
  await quietServer();
  await ensureWorkspace(WS, 'StarNest');
  const dir = projectDir(WS, project);
  await cp(join(FIXTURES, '_base'), dir, { recursive: true });
  await cp(join(FIXTURES, 'C-A11Y-01/theme-dark-only'), dir, { recursive: true });
  const s01 = await readFile(join(dir, 'screens/S01/index.html'), 'utf8');
  await cp(join(dir, 'screens/S02'), join(dir, 'screens/S03'), { recursive: true });
  await writeFile(join(dir, 'screens/S03/index.html'), S03_HTML(s01));
  const screen = JSON.parse(await readFile(join(dir, 'screens/S03/screen.json'), 'utf8')) as Record<string, unknown>;
  await writeFile(join(dir, 'screens/S03/screen.json'), `${JSON.stringify({ ...screen, code: 'S03', name: 'Màn nhiều lỗi' }, null, 2)}\n`);
  await waitForChecks(project, { S01: [0, 1], S02: [0, 0], S03: [2, 1] });
}

type Summary = ProjectChecksResponse['frames'][string];
type Counts = Record<string, [number, number]>;

/** Chờ mọi frame có kết quả xong ở cả hai theme với số lỗi Chặn (Sáng, Tối) như mong đợi. */
export async function waitForChecks(project: string, expected: Counts): Promise<void> {
  await waitFor(
    async () => {
      const response = await request<ProjectChecksResponse>('GET', `/api/projects/${WS}/${project}/checks`);
      if (response.status !== 200) return false;
      return Object.entries(expected).every(([frame, [light, dark]]) => {
        const themes = (response.json.frames[frame] as Summary | undefined)?.themes;
        return themes?.light?.status === 'ready' && themes.dark?.status === 'ready' && themes.light.counts?.block === light && themes.dark.counts?.block === dark;
      });
    },
    { timeoutMs: 180_000 },
  ).catch(async (error: unknown) => {
    const response = await getChecks(project);
    const seen = Object.fromEntries(Object.entries(response.frames).map(([frame, summary]) => [frame, Object.fromEntries(Object.entries(summary.themes).map(([theme, entry]) => [theme, `${entry.status}/${entry.counts.block}`]))]));
    throw new Error(`${(error as Error).message}; mong đợi ${JSON.stringify(expected)}, thực tế ${JSON.stringify(seen)}`);
  });
}

/**
 * Chờ server hết việc: các test trước (sample-project nhiều frame, mỗi frame hai theme) để lại hàng đợi render,
 * và việc kiểm đang chạy làm các mốc thời gian của test này trôi đi. Rảnh là không có sự kiện nào trong `quietMs`.
 */
export async function quietServer(quietMs = 3000, timeoutMs = 300_000): Promise<void> {
  const socket = new WebSocket(`ws://127.0.0.1:${API_PORT}/ws`);
  let last = Date.now();
  socket.addEventListener('message', () => (last = Date.now()));
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve());
    socket.addEventListener('error', () => reject(new Error('Không mở được WebSocket')));
  });
  try {
    last = Date.now();
    await waitFor(async () => Date.now() - last >= quietMs, { timeoutMs, intervalMs: 250 });
  } finally {
    socket.close();
  }
}

/**
 * Chờ bộ kiểm của project yên: không theme nào `pending` suốt `stableMs` liên tiếp (dài hơn debounce của watcher,
 * để kịp thấy file vừa sửa), rồi mới xoá project. Xoá khi server còn ghi `.studio/checks/…` thì `rm` ném ENOTEMPTY.
 */
export async function resetChecksProject(project: string, { stableMs = 1000, timeoutMs = 60_000 } = {}): Promise<void> {
  let since = Date.now();
  try {
    await waitFor(
      async () => {
        const response = await request<ProjectChecksResponse>('GET', `/api/projects/${WS}/${project}/checks`);
        if (response.status === 404) return true;
        const busy = response.status !== 200 || Object.values(response.json.frames).some((summary) => Object.values(summary.themes).some((entry) => entry.status === 'pending'));
        if (busy) since = Date.now();
        return Date.now() - since >= stableMs;
      },
      { timeoutMs },
    );
  } finally {
    await resetProject(project);
  }
}

export const getChecks = async (project: string): Promise<ProjectChecksResponse> => (await request<ProjectChecksResponse>('GET', `/api/projects/${WS}/${project}/checks`)).json;

export const screenJsonPath = (project: string, screen: string): string => join(projectDir(WS, project), 'screens', screen, 'screen.json');
export const readScreen = async (project: string, screen: string) => JSON.parse(await readFile(screenJsonPath(project, screen), 'utf8')) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Chạy `studio` thật trong tiến trình con với STUDIO_HOME của e2e (server đang chạy nên CLI đi qua REST). */
export async function studioCli(args: string[], env: Record<string, string> = {}): Promise<CliResult> {
  try {
    const { stdout, stderr } = await run('node', [join(REPO, 'packages/cli/dist/bin.js'), ...args], { env: { ...process.env, STUDIO_HOME: E2E_HOME, ...env }, timeout: 90_000 });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    return { code: typeof failure.code === 'number' ? failure.code : -1, stdout: failure.stdout ?? '', stderr: failure.stderr ?? '' };
  }
}

/** Giả lập trạng thái kiểm của server cho `GET …/checks` (dùng để dừng ở trạng thái "đang chạy" vốn chỉ kéo dài vài trăm ms). */
export type ChecksMode = 'real' | 'running' | 'first';
export interface ChecksOverride {
  mode: ChecksMode;
}

export async function overrideChecks(page: Page, override: ChecksOverride): Promise<void> {
  await page.route(/\/api\/projects\/[^/]+\/[^/]+\/checks(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET' || override.mode === 'real') return route.continue();
    const response = await route.fetch();
    const body = (await response.json()) as ProjectChecksResponse;
    for (const summary of Object.values(body.frames)) {
      for (const theme of Object.keys(summary.themes)) {
        const entry = summary.themes[theme];
        if (!entry) continue;
        entry.status = 'pending';
        if (override.mode === 'first') {
          delete entry.findings;
          delete entry.ranAt;
          entry.counts = { block: 0, should: 0, hint: 0 };
        }
      }
    }
    return route.fulfill({ response, json: body });
  });
}

/** Mở một thread comment trống để reply từ CLI (xem e2e/e8-checks). */
export const expectNoReload = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => (window as unknown as { __kept?: string }).__kept)).toBe('còn');
};
export const markPage = (page: Page): Promise<void> => page.evaluate(() => ((window as unknown as { __kept: string }).__kept = 'còn'));
