import { cp, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LanOptions } from '../src/lan/lan-app.js';
import type { LanTimer } from '../src/lan/lan-server.js';
import { startServer } from '../src/main.js';
import type { RunningServer } from '../src/main.js';
import { FakeRenderer } from './harness.js';

export const FIXTURE_HOME = fileURLToPath(new URL('../../../fixtures/lan-sample', import.meta.url));
export const WS = 'starnest';
export const PROJECT = 'hoc-lai-o-to';
export const OTHER_PROJECT = 'du-an-khac';
export const SECRET = 'BI-MAT-NGOAI-PROJECT';
export const TWO_HOURS = 2 * 60 * 60 * 1000;
export const T0 = Date.UTC(2026, 9, 30, 8, 0, 0);

export interface Res {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
  json: () => unknown;
}

/** Raw HTTP: does not normalize the path (keeps ../, %2e%2e) and does not keep connections alive. */
export function request(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; rawPath?: string } = {},
): Promise<Res> {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: u.hostname,
        port: u.port,
        path: init.rawPath ?? u.pathname + u.search,
        method: init.method ?? 'GET',
        headers: init.headers,
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json: () => JSON.parse(text) });
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end(init.body);
  });
}

export const postJson = (url: string, body: unknown) =>
  request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Fake timer: runs only when fire() is called. */
export class FakeTimer implements LanTimer {
  pending = new Map<number, { fn: () => void; ms: number }>();
  cleared: number[] = [];
  private next = 1;

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.next++;
    this.pending.set(id, { fn, ms });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.cleared.push(handle as number);
    this.pending.delete(handle as number);
  }

  fireAll(): void {
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const t of all) t.fn();
  }
}

/** Temporary $STUDIO_HOME: fixture copy + a second project + secret files outside the project. */
export async function makeHome(): Promise<string> {
  const home = await mkdtemp(path.join(os.tmpdir(), 'studio-lan-test-'));
  await cp(FIXTURE_HOME, home, { recursive: true });
  const other = path.join(home, 'workspaces', WS, 'projects', OTHER_PROJECT);
  await mkdir(path.join(other, 'screens', 'S01'), { recursive: true });
  await writeFile(path.join(other, 'project.json'), JSON.stringify({ name: 'Dự án khác' }));
  await writeFile(path.join(other, 'screens', 'S01', 'index.html'), '<html><body>khac</body></html>');
  await writeFile(path.join(home, 'workspaces', WS, 'secret.txt'), SECRET);
  await writeFile(path.join(home, 'secret.txt'), SECRET);
  return home;
}

export interface Harness {
  server: RunningServer;
  home: string;
  local: string;
  clock: { now: number };
  timer: FakeTimer;
  logs: string[];
  close: () => Promise<void>;
}

export async function startHarness(overrides: Partial<LanOptions> = {}): Promise<Harness> {
  const home = await makeHome();
  const webDist = path.join(home, 'web-dist');
  await mkdir(webDist, { recursive: true });
  await writeFile(path.join(webDist, 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
  const clock = { now: T0 };
  const timer = new FakeTimer();
  const logs: string[] = [];
  const server = await startServer({
    home,
    port: 0,
    framePort: 0,
    logger: false,
    core: { renderer: new FakeRenderer() },
    lan: {
      host: '127.0.0.1',
      port: 0,
      framePort: 0,
      webDist,
      now: () => clock.now,
      timer,
      log: (line) => logs.push(line),
      ...overrides,
    },
  });
  return {
    server,
    home,
    local: `http://127.0.0.1:${server.port}`,
    clock,
    timer,
    logs,
    close: async () => {
      await server.stop();
      await rm(home, { recursive: true, force: true });
    },
  };
}

export interface Enabled {
  url: string;
  token: string;
  appOrigin: string;
  expiresAt: string;
}

export async function enableLan(h: Harness, project = PROJECT): Promise<Enabled> {
  const res = await postJson(`${h.local}/api/lan`, { workspace: WS, project });
  if (res.status !== 200) throw new Error(`POST /api/lan ${res.status} ${res.text}`);
  const body = res.json() as { url: string; expiresAt: string };
  const u = new URL(body.url);
  return { url: body.url, token: u.searchParams.get('token') ?? '', appOrigin: u.origin, expiresAt: body.expiresAt };
}

export async function getPrototype(appOrigin: string, token: string) {
  return request(`${appOrigin}/api/lan/prototype?token=${encodeURIComponent(token)}`);
}

export async function frameBaseOf(e: Enabled): Promise<string> {
  const res = await getPrototype(e.appOrigin, e.token);
  return (res.json() as { frameBase: string }).frameBase;
}

/** Connection refused (listener closed). */
export async function isRefused(url: string): Promise<boolean> {
  try {
    await request(url);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ECONNREFUSED';
  }
}

/** Sends a WebSocket upgrade request and returns the response status. */
export function upgradeStatus(url: string): Promise<{ status: number; headers: IncomingHttpHeaders }> {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      agent: false,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
      },
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve({ status: res.statusCode ?? 0, headers: res.headers });
    });
    req.on('response', (res) => {
      res.resume();
      resolve({ status: res.statusCode ?? 0, headers: res.headers });
    });
    req.on('error', reject);
    req.end();
  });
}
