import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { REF, WS, FakeRenderer, boot, cleanup, forbiddenRenderer, http, makeHome, readText, stopAll, studio } from '../test/helpers.js';
import { pngSize } from './png.js';
import type { RunningServer } from '../../../apps/server/src/main.js';

const execFileAsync = promisify(execFile);
const BIN = resolve(import.meta.dirname, '../dist/bin.js');

let home: string;
let dir: string;
let server: RunningServer;
let fake: FakeRenderer;

const CTA = { rule: 'C-A11Y-01', severity: 'block', node: 'S07.cta', message: 'Tương phản 2.1:1' } as const;

beforeAll(async () => {
  ({ home, projectDir: dir } = await makeHome());
  fake = new FakeRenderer({ concurrency: 2 });
  fake.findings = (request) => (request.frame === 'S07' ? [CTA] : []);
  server = await boot(home, { core: { renderer: fake, debounceMs: 40 } });
  await server.core.idle();
}, 30_000);
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

/** Chạy CLI khi server đang chạy: renderer cục bộ bị cấm, nên mọi việc phải đi qua REST. */
const cli = (...argv: string[]) => studio(home, argv, forbiddenRenderer);

describe('AC23: CLI dùng server đang chạy (renderer của server, không mở Chromium thứ hai)', () => {
  it('check: kết quả đi qua REST; counts và waived theo screen.json của server', async () => {
    const result = await cli('check', REF, '--frame', 'S07', '--json');
    expect(result.code, result.stderr).toBe(2);
    expect(result.out.project).toBe(REF);
    expect(result.out.counts).toEqual({ block: 2, should: 0, hint: 0 });
    expect(result.out.findings.map((finding: { frame: string; rule: string; theme: string; waived: boolean }) => [finding.frame, finding.rule, finding.theme, finding.waived])).toEqual([
      ['S07', 'C-A11Y-01', 'light', false],
      ['S07', 'C-A11Y-01', 'dark', false],
    ]);
    expect(result.err.error.code).toBe('CHECK_BLOCKED');
  });

  it('check mọi frame: sạch thì mã 0 (không cần chạy lại khi server đã có kết quả)', async () => {
    const result = await cli('check', REF, '--frame', 'S01', '--theme', 'dark', '--json');
    expect(result.code, result.stderr).toBe(0);
    expect(result.out).toEqual({ project: REF, findings: [], counts: { block: 0, should: 0, hint: 0 } });
  });

  it('snap: server chụp bằng renderer của nó (một lần mỗi theme), CLI ghi PNG 1x và 2x', async () => {
    const before = fake.calls.length;
    const out = join(dir, 'ra');
    const result = await cli('snap', REF, '--frame', 'S07', '--out', out, '--json');
    expect(result.code, result.stderr).toBe(0);
    const rendered = fake.calls.slice(before).filter((call) => call.frame === 'S07');
    expect(rendered.map((call) => [call.theme, call.png1x]).sort()).toEqual([['dark', true], ['light', true]]);

    expect(Object.keys(result.out).sort()).toEqual(['frame', 'images', 'version']);
    const canvas = (await http(server.port, `/api/projects/${REF}/canvas`)).json<{ pages: { frames: { id: string; version: string }[] }[] }>();
    expect(result.out.version).toBe(canvas.pages.flatMap((page) => page.frames).find((frame) => frame.id === 'S07')?.version);
    expect(result.out.images).toHaveLength(4);
    for (const image of result.out.images) {
      expect(pngSize(await readFile(image.path))).toEqual({ width: image.width, height: image.height });
    }
    expect(JSON.stringify(result.out).length).toBeLessThan(2000);
  });

  it('tiến trình CLI thật không mở Chromium: không có trình duyệt nào để mở mà lệnh vẫn chạy được', async () => {
    const env = { ...process.env, STUDIO_HOME: home, PLAYWRIGHT_BROWSERS_PATH: join(home, 'khong-co-trinh-duyet') };
    const before = fake.calls.length;
    const out = join(dir, 'ra-tien-trinh');
    const { stdout } = await execFileAsync(process.execPath, [BIN, 'snap', REF, '--frame', 'S01', '--theme', 'light', '--out', out, '--json'], { env });
    expect(JSON.parse(stdout).images).toHaveLength(2);
    expect(fake.calls.length - before).toBe(1);

    const failed = await execFileAsync(process.execPath, [BIN, 'check', REF, '--frame', 'S07', '--json'], { env }).catch((error: { code: number; stdout: string }) => error);
    expect(failed).toMatchObject({ code: 2 });
    expect(JSON.parse((failed as { stdout: string }).stdout).counts.block).toBe(2);
  }, 30_000);

  it('status: GATE_BLOCKED qua API (mã 2, counts theo theme, findings), screen.json không đổi; thêm miễn trừ thì mã 0', async () => {
    const before = await readText(dir, 'screens/S07/screen.json');
    const blocked = await cli('status', REF, 'S07', 'in-review', '--json');
    expect(blocked.code).toBe(2);
    expect(blocked.stdout).toBe('');
    expect(blocked.err).toEqual({
      error: {
        code: 'GATE_BLOCKED',
        message: expect.any(String),
        counts: { light: 1, dark: 1 },
        findings: [
          { frame: 'S07', rule: 'C-A11Y-01', theme: 'light', node: 'S07.cta', message: 'Tương phản 2.1:1' },
          { frame: 'S07', rule: 'C-A11Y-01', theme: 'dark', node: 'S07.cta', message: 'Tương phản 2.1:1' },
        ],
      },
    });
    expect(await readText(dir, 'screens/S07/screen.json')).toBe(before);

    const waiver = await http(server.port, `/api/projects/${REF}/frames/S07/waivers`, { method: 'POST', body: { rule: 'C-A11Y-01', node: 'S07.cta', reason: 'Đã duyệt' } });
    expect(waiver.status).toBe(201);
    const passed = await cli('status', REF, 'S07', 'in-review', '--json');
    expect(passed.code, passed.stderr).toBe(0);
    expect(passed.out).toMatchObject({ frame: 'S07', status: 'in-review' });
    expect(JSON.parse(await readText(dir, 'screens/S07/screen.json')).status).toBe('in-review');
  });

  it('status approved: mã 4 (server nhận ra CLI là agent)', async () => {
    const result = await cli('status', REF, 'S07', 'approved', '--json');
    expect(result.code).toBe(4);
    expect(result.err.error.code).toBe('STATUS_FORBIDDEN');
  });

  it('mã thoát 3 và 4 giống chế độ cục bộ', async () => {
    expect((await cli('check', REF, '--frame', 'S99')).code).toBe(3);
    expect((await cli('check', `${WS}/khong-co`)).code).toBe(3);
    expect((await cli('check', 'khong-co/app')).code).toBe(3);
    expect((await cli('check', REF, '--theme', 'sepia')).code).toBe(4);
    expect((await cli('snap', REF, '--frame', 'S99')).code).toBe(3);
    expect((await cli('snap', REF, '--frame', 'S07', '--theme', 'sepia')).code).toBe(4);
    expect((await cli('status', REF, 'S99', 'draft')).code).toBe(3);
    expect((await cli('status', `${WS}/khong-co`, 'S07', 'draft')).code).toBe(3);
  });
});

describe('AC23: server.json cũ hoặc server không trả lời thì CLI tự chạy cục bộ', () => {
  let local: FakeRenderer;
  let stalled: Server | undefined;
  const sockets: Socket[] = [];
  let other: string;
  beforeEach(async () => {
    ({ home: other } = await makeHome());
    local = new FakeRenderer();
  });
  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.destroy();
    await new Promise<void>((done) => (stalled ? stalled.close(() => done()) : done()));
    stalled = undefined;
    await cleanup(other);
  });

  const writeInfo = (info: { pid: number; port: number }) => writeFile(join(other, 'server.json'), JSON.stringify({ ...info, framePort: info.port + 1, startedAt: new Date().toISOString() }));
  const runLocal = () => studio(other, ['check', REF, '--frame', 'S07', '--theme', 'light', '--json'], () => local);

  it('pid đã chết', async () => {
    const finished = spawnSync(process.execPath, ['-e', '']);
    await writeInfo({ pid: finished.pid, port: server.port });
    const result = await runLocal();
    expect(result.code, result.stderr).toBe(0);
    expect(local.calls.map((call) => call.frame)).toEqual(['S07']);
  });

  it('pid còn sống nhưng cổng không ai nghe', async () => {
    const closed = await new Promise<number>((done) => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const { port } = probe.address() as { port: number };
        probe.close(() => done(port));
      });
    });
    await writeInfo({ pid: process.pid, port: closed });
    const result = await runLocal();
    expect(result.code, result.stderr).toBe(0);
    expect(local.calls).toHaveLength(1);
  });

  it('server nhận kết nối nhưng không trả lời: bỏ qua sau ≤ 500 ms rồi chạy cục bộ', async () => {
    const port = await new Promise<number>((done) => {
      stalled = createServer((socket) => sockets.push(socket)).listen(0, '127.0.0.1', () => done((stalled?.address() as { port: number }).port));
    });
    await writeInfo({ pid: process.pid, port });
    const started = performance.now();
    const result = await runLocal();
    const elapsed = performance.now() - started;
    expect(result.code, result.stderr).toBe(0);
    expect(local.calls).toHaveLength(1);
    expect(elapsed).toBeGreaterThanOrEqual(450);
    expect(elapsed).toBeLessThan(2500);
  });

  it('server.json hỏng: chạy cục bộ', async () => {
    await writeFile(join(other, 'server.json'), '{"pid":');
    const result = await runLocal();
    expect(result.code, result.stderr).toBe(0);
    expect(local.calls).toHaveLength(1);
  });
});
