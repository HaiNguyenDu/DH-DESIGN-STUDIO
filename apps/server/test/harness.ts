import { request as httpRequest } from 'node:http';
import { cp, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createWorkspace, projectDir } from '@studio/core';
import type { CheckFinding, FrameFacts, FrameNodes } from '@studio/contract';
import type { FrameRenderer, RenderOutput, RenderRequest } from '@studio/renderer';
import { WebSocket } from 'ws';
import { startServer, type RunningServer, type StartOptions } from '../src/main.js';

export const SAMPLE = resolve(import.meta.dirname, '../../../fixtures/sample-project');
export const WS = 'starnest';
export const PROJECT = 'hoc-lai-o-to';
export const REF = `${WS}/${PROJECT}`;
export const FRAME_COUNT = 12;

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export async function waitUntil<T>(probe: () => T | Promise<T>, { timeoutMs = 10_000, intervalMs = 25, what = 'điều kiện' } = {}): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value as NonNullable<T>;
    if (Date.now() > deadline) throw new Error(`Hết ${timeoutMs} ms chờ ${what}`);
    await sleep(intervalMs);
  }
}

export interface TestHome {
  home: string;
  projectDir: string;
}

/** STUDIO_HOME tạm có workspace `starnest` và sample-project chép vào. */
export async function makeHome(): Promise<TestHome> {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'studio-it-')));
  await createWorkspace({ home, name: 'Starnest', slug: WS });
  const dir = projectDir(home, WS, PROJECT);
  await cp(SAMPLE, dir, { recursive: true });
  return { home, projectDir: dir };
}

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

/** Renderer giả: ghi lại thứ tự job, trả kết quả đúng schema, không mở Chromium. */
export class FakeRenderer implements FrameRenderer {
  readonly calls: RenderRequest[] = [];
  readonly concurrency: number;
  delayMs: number;
  /** Bản đồ node trả về cho mọi frame; mặc định chỉ có node gốc của màn. */
  nodes: FrameNodes['nodes'] | undefined;
  /** Vi phạm trả về cho từng request; mặc định không có. Test đổi hàm này để mô phỏng luật bắt lỗi. */
  findings: (request: RenderRequest) => Omit<CheckFinding, 'theme'>[] = () => [];
  /** Số đo xuyên màn khi request đặt `facts`; mặc định không có fixture, role, nav hay khối nào. */
  facts: (request: RenderRequest) => Partial<Pick<FrameFacts, 'fixtures' | 'roles' | 'navs' | 'blocks'>> = () => ({});

  constructor({ concurrency = 1, delayMs = 0 } = {}) {
    this.concurrency = concurrency;
    this.delayMs = delayMs;
  }

  async start(): Promise<void> {}
  async close(): Promise<void> {}

  async render(request: RenderRequest): Promise<RenderOutput> {
    this.calls.push(request);
    if (this.delayMs) await sleep(this.delayMs);
    const findings = this.findings(request).map((finding) => ({ ...finding, theme: request.theme }));
    const counts = { block: 0, should: 0, hint: 0 };
    for (const finding of findings) counts[finding.severity] += 1;
    return {
      images: { '2x': PNG_1X1, '1x': PNG_1X1, '0.25x': PNG_1X1 },
      ...(request.png1x && { png1x: PNG_1X1 }),
      nodes: {
        schemaVersion: 1,
        frame: request.frame,
        version: request.version,
        theme: request.theme,
        nodes: this.nodes ?? { [request.frame.split('@')[0] as string]: { rect: { x: 0, y: 0, width: request.width, height: request.height }, text: '' } },
      },
      checks: {
        schemaVersion: 1,
        frame: request.frame,
        version: request.version,
        theme: request.theme,
        ranAt: new Date().toISOString(),
        findings,
        counts,
      },
      ...(request.facts && {
        facts: { schemaVersion: 1, frame: request.frame, version: request.version, theme: request.theme, fixtures: [], roles: [], navs: [], blocks: [], ...this.facts(request) },
      }),
    };
  }
}

const running: RunningServer[] = [];

/** Khởi động server trên cổng ngẫu nhiên. `afterEach(stopAll)` dọn những server còn sót. */
export async function boot(home: string, options: StartOptions = {}): Promise<RunningServer> {
  const server = await startServer({ home, port: 0, framePort: 0, logger: false, ...options });
  running.push(server);
  return server;
}

export async function stopAll(): Promise<void> {
  await Promise.all(running.splice(0).map((server) => server.stop().catch(() => undefined)));
}

export interface HttpResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  json<T = any>(): T; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** HTTP thô qua node:http: giữ nguyên đường dẫn (không chuẩn hoá `..`) và cho đặt Host/Origin tuỳ ý. */
export function http(port: number, path: string, options: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<HttpResult> {
  const payload = options.body === undefined ? undefined : typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  return new Promise((resolveRequest, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: { ...(payload !== undefined && { 'content-type': 'application/json' }), ...options.headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          resolveRequest({ status: res.statusCode ?? 0, headers: res.headers, body, json: <T>() => JSON.parse(body) as T });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

export interface WsMessage {
  event: string;
  data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  at: number;
  raw: string;
}

/** Client WS: giữ mọi tin nhận được kèm thời điểm nhận. */
export class WsClient {
  readonly messages: WsMessage[] = [];
  readonly #waiters = new Set<() => void>();

  private constructor(readonly socket: WebSocket) {
    socket.on('message', (raw) => {
      const text = raw.toString();
      const parsed = JSON.parse(text) as { event: string; data: unknown };
      this.messages.push({ event: parsed.event, data: parsed.data, at: performance.now(), raw: text });
      for (const wake of [...this.#waiters]) wake();
    });
  }

  static connect(port: number, headers: Record<string, string> = {}, path = '/ws'): Promise<WsClient> {
    return new Promise((resolveClient, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers });
      const client = new WsClient(socket);
      socket.once('open', () => resolveClient(client));
      socket.once('error', reject);
      socket.once('unexpected-response', (_req, res) => reject(Object.assign(new Error(`Upgrade bị từ chối: ${res.statusCode}`), { statusCode: res.statusCode })));
    });
  }

  get open(): boolean {
    return this.socket.readyState === WebSocket.OPEN;
  }

  mark(): number {
    return this.messages.length;
  }

  send(message: unknown): void {
    this.socket.send(typeof message === 'string' ? message : JSON.stringify(message));
  }

  /** Chờ tin `event` (khớp `where`) đến sau mốc `from`. */
  waitFor(event: string, where: (data: any) => boolean = () => true, { from = 0, timeoutMs = 10_000 } = {}): Promise<WsMessage> { // eslint-disable-line @typescript-eslint/no-explicit-any
    return new Promise((resolveMessage, reject) => {
      const check = () => {
        const found = this.messages.slice(from).find((message) => message.event === event && where(message.data));
        if (!found) return false;
        clearTimeout(timer);
        this.#waiters.delete(check);
        resolveMessage(found);
        return true;
      };
      const timer = setTimeout(() => {
        this.#waiters.delete(check);
        reject(new Error(`Hết ${timeoutMs} ms chờ sự kiện ${event}; đã nhận: ${this.messages.slice(from).map((m) => m.event).join(', ') || '(không có)'}`));
      }, timeoutMs);
      if (!check()) this.#waiters.add(check);
    });
  }

  async close(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((done) => {
      this.socket.once('close', () => done());
      this.socket.close();
    });
  }
}

export const cleanup = (...dirs: string[]) => Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
