import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { WebSocket } from 'ws';
import { startServer, type RunningServer } from '../apps/server/dist/main.js';
import { REPO } from './support/env.js';

// Dev server Vite là đường duy nhất để chạy UI: proxy `/ws` không được làm vô hiệu kiểm Origin của server (AC17).
const WEB_PORT = 5373;
const idleRenderer = { concurrency: 1, start: async () => {}, close: async () => {}, render: async () => { throw new Error('không dùng'); } };

let home: string;
let server: RunningServer;
let vite: ViteDevServer;

test.beforeAll(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'studio-e2e-proxy-')));
  server = await startServer({ home, port: 0, framePort: 0, logger: false, core: { renderer: idleRenderer } });
  process.env['STUDIO_API_PORT'] = String(server.port);
  process.env['STUDIO_WEB_PORT'] = String(WEB_PORT);
  vite = await createServer({ root: join(REPO, 'apps/web'), logLevel: 'silent' });
  await vite.listen();
});

test.afterAll(async () => {
  await vite?.close();
  await server?.stop();
  await rm(home, { recursive: true, force: true });
});

/** Mở WS qua proxy Vite với Origin cho trước; trả mã HTTP bị từ chối hoặc 'open'. */
const connect = (origin: string | undefined): Promise<number | 'open'> =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${WEB_PORT}/ws`, { headers: origin === undefined ? {} : { Origin: origin } });
    socket.once('open', () => {
      socket.close();
      resolve('open');
    });
    socket.once('unexpected-response', (_req, res) => {
      resolve(res.statusCode ?? 0);
      socket.terminate();
    });
    socket.once('error', reject);
  });

test('WS qua proxy Vite: Origin lạ bị server từ chối', async () => {
  for (const origin of ['https://evil.example.com', 'http://127.0.0.1:9999', `http://127.0.0.1.evil.com:${WEB_PORT}`, 'null']) {
    expect(await connect(origin), origin).toBe(403);
  }
});

test('WS qua proxy Vite: Origin của Vite (127.0.0.1 và localhost) được nhận', async () => {
  expect(await connect(`http://127.0.0.1:${WEB_PORT}`)).toBe('open');
  expect(await connect(`http://localhost:${WEB_PORT}`)).toBe('open');
});

test('REST qua proxy Vite: ghi với Origin lạ bị từ chối, Origin của Vite được nhận', async () => {
  const post = (origin: string, name: string) =>
    fetch(`http://127.0.0.1:${WEB_PORT}/api/workspaces`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ name }) });
  expect((await post('https://evil.example.com', 'Bị chặn')).status).toBe(403);
  expect((await post(`http://127.0.0.1:${WEB_PORT}`, 'Được nhận')).status).toBe(201);
});
