import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { connect } from 'node:net';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createProject } from '@studio/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROJECT, REF, WS, FakeRenderer, WsClient, boot, cleanup, http, makeHome, stopAll, waitUntil } from './harness.js';

const exec = promisify(execFile);

/**
 * Tiến trình Chromium của Playwright (đường dẫn chứa ms-playwright) do `owner` mở hoặc đã mồ côi (cha là launchd);
 * không đụng Chrome của người dùng, cũng không tính Chromium của các file test khác đang chạy song song.
 */
async function playwrightChromium(owner = process.pid): Promise<Map<number, string>> {
  const { stdout } = await exec('ps', ['-axo', 'pid=,ppid=,command=']);
  const found = new Map<number, string>();
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (match && [owner, 1].includes(Number(match[2])) && /ms-playwright/.test(match[3] as string)) found.set(Number(match[1]), match[3] as string);
  }
  return found;
}

const portOpen = (port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.once('connect', () => (socket.destroy(), done(true)));
    socket.once('error', () => done(false));
  });

const homes: string[] = [];
afterEach(async () => {
  await stopAll();
  await cleanup(...homes.splice(0));
});
const newHome = async () => {
  const made = await makeHome();
  homes.push(made.home);
  return made;
};

describe('AC14: khởi động và tắt', () => {
  it('AC14: tắt theo thứ tự frameApp, app, core; cả hai cổng đóng và không còn Chromium mồ côi', async () => {
    const { home } = await newHome();
    const before = new Set((await playwrightChromium()).keys());
    const server = await boot(home);
    const order: string[] = [];
    // Thứ tự đóng quan sát qua sự kiện 'close' của hai http server và lúc core.stop được gọi.
    server.frameApp.getHttpServer().once('close', () => order.push('frameApp'));
    server.app.getHttpServer().once('close', () => order.push('app'));
    const stopCore = server.core.stop.bind(server.core);
    vi.spyOn(server.core, 'stop').mockImplementation(() => (order.push('core'), stopCore()));

    expect(server.port).not.toBe(server.framePort);
    expect(await portOpen(server.port)).toBe(true);
    expect(await portOpen(server.framePort)).toBe(true);
    // Có Chromium thật đang chạy, nếu không thì kiểm "không còn" vô nghĩa.
    const started = await waitUntil(async () => [...(await playwrightChromium()).keys()].filter((pid) => !before.has(pid)), { what: 'Chromium khởi động' }).catch(() => []);
    expect(started.length).toBeGreaterThan(0);

    await server.stop();

    expect(order).toEqual(['frameApp', 'app', 'core']);
    expect(await portOpen(server.port)).toBe(false);
    expect(await portOpen(server.framePort)).toBe(false);
    const after = await waitUntil(async () => ([...(await playwrightChromium()).keys()].filter((pid) => !before.has(pid)).length === 0 ? [] as number[] : undefined), { what: 'Chromium thoát' }).catch(() => undefined);
    expect(after).toEqual([]);
  }, 60_000);

  it('AC14: stop() gọi nhiều lần vẫn an toàn', async () => {
    const { home } = await newHome();
    const server = await boot(home, { core: { renderer: new FakeRenderer() } });
    await Promise.all([server.stop(), server.stop()]);
    await server.stop();
    expect(await portOpen(server.port)).toBe(false);
  });

  it('AC14: cổng bận thì khởi động ném lỗi và không để lại cổng hay Chromium', async () => {
    const { home } = await newHome();
    const first = await boot(home, { core: { renderer: new FakeRenderer() } });
    const before = new Set((await playwrightChromium()).keys());
    await expect(boot(home, { port: first.port, framePort: 0 })).rejects.toThrow();
    expect(await portOpen(first.port)).toBe(true);
    await waitUntil(async () => [...(await playwrightChromium()).keys()].every((pid) => before.has(pid)), { what: 'Chromium của lần khởi động lỗi thoát' });
  }, 60_000);

  describe.each(['SIGINT', 'SIGTERM'] as const)('tín hiệu %s trên tiến trình thật', (signal) => {
    it(`AC14: main.js tự bắt ${signal}, thoát mã 0, đóng 4317/4318, không còn Chromium`, async (ctx) => {
      if ((await portOpen(4317)) || (await portOpen(4318))) ctx.skip();
      const { home } = await newHome();
      const before = new Set((await playwrightChromium()).keys());
      const entry = resolve(import.meta.dirname, '../dist/main.js');
      const child = spawn(process.execPath, [entry], { env: { ...process.env, STUDIO_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk));
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk));
      const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) => child.once('exit', (code, sig) => done({ code, signal: sig })));
      try {
        await waitUntil(() => stdout.includes('Studio: http://127.0.0.1:4317'), { timeoutMs: 30_000, what: `server khởi động (stderr: ${stderr})` });
        expect(await portOpen(4317)).toBe(true);
        expect(await portOpen(4318)).toBe(true);
        child.kill(signal);
        const result = await exited;
        expect(result).toEqual({ code: 0, signal: null });
      } finally {
        child.kill('SIGKILL');
      }
      expect(await portOpen(4317)).toBe(false);
      expect(await portOpen(4318)).toBe(false);
      await waitUntil(async () => [...(await playwrightChromium(child.pid as number)).keys()].every((pid) => before.has(pid)), { what: 'Chromium thoát' });
    }, 90_000);
  });
});

describe('AC24: tắt, sửa STUDIO_HOME, bật lại', () => {
  it('AC24: REST phản ánh file đã sửa và project thêm khi server tắt; client WS mới nhận sự kiện bình thường', async () => {
    const { home, projectDir } = await newHome();
    const renderer = () => new FakeRenderer({ concurrency: 2 });

    const first = await boot(home, { core: { renderer: renderer() } });
    const before = (await http(first.port, `/api/workspaces/${WS}/projects`)).json<Array<{ slug: string; name: string }>>();
    expect(before.map((p) => p.slug)).toEqual([PROJECT]);
    expect(before[0]?.name).toBe('Học lái ô tô');
    await first.stop();
    expect(await portOpen(first.port)).toBe(false);

    // Sửa file hiện có, thêm project mới và thêm màn lúc server tắt.
    const file = join(projectDir, 'project.json');
    const project = JSON.parse(await readFile(file, 'utf8')) as { name: string };
    await writeFile(file, JSON.stringify({ ...project, name: 'Học lái xe (đã sửa)' }, null, 2));
    await createProject({ home, workspace: WS, name: 'Dự án thêm lúc tắt' });

    const second = await boot(home, { core: { renderer: renderer() } });
    const list = (await http(second.port, `/api/workspaces/${WS}/projects`)).json<Array<{ slug: string; name: string }>>();
    expect(list.map((p) => p.name).sort()).toEqual(['Dự án thêm lúc tắt', 'Học lái xe (đã sửa)']);
    const workspaces = (await http(second.port, '/api/workspaces')).json<Array<{ slug: string; projectCount: number }>>();
    expect(workspaces).toEqual([expect.objectContaining({ slug: WS, projectCount: 2 })]);
    const canvas = (await http(second.port, `/api/projects/${REF}/canvas`)).json<{ pages: Array<{ frames: unknown[] }> }>();
    expect(canvas.pages.flatMap((page) => page.frames)).toHaveLength(12);

    // Client WS mới kết nối được và nhận sự kiện bình thường.
    const client = await WsClient.connect(second.port);
    const mark = client.mark();
    await appendFile(join(projectDir, 'screens/S02/index.html'), '\n<!-- sửa sau khi bật lại -->\n');
    const changed = await client.waitFor('frame.changed', (data) => data.id === 'S02', { from: mark });
    expect(changed.data.project).toBe(REF);
    await client.waitFor('frame.snapshot', (data) => data.id === 'S02', { from: mark });
    await client.close();
  }, 60_000);

  it('AC24: bật lại với cùng một thư mục nhiều lần liên tiếp vẫn nhất quán', async () => {
    const { home } = await newHome();
    for (let round = 0; round < 3; round += 1) {
      const server = await boot(home, { core: { renderer: new FakeRenderer({ concurrency: 2 }) } });
      const list = (await http(server.port, `/api/workspaces/${WS}/projects`)).json<unknown[]>();
      expect(list).toHaveLength(1);
      await server.stop();
    }
  }, 60_000);
});
