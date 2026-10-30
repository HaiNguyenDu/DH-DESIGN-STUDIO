import { appendFile, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FrameChecksSchema } from '@studio/contract';
import { afterEach, describe, expect, it } from 'vitest';
import { FRAME_COUNT, REF, FakeRenderer, WsClient, boot, cleanup, http, makeHome, sleep, stopAll, waitUntil, type TestHome } from './harness.js';

const homes: string[] = [];
const clients: WsClient[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await stopAll();
  await cleanup(...homes.splice(0));
});
const newHome = async (): Promise<TestHome> => {
  const made = await makeHome();
  homes.push(made.home);
  return made;
};
const connect = async (port: number) => {
  const client = await WsClient.connect(port);
  clients.push(client);
  return client;
};

describe('AC19: watcher → frame.changed ≤ 500 ms', () => {
  it('AC19: sửa index.html thì client WS nhận frame.changed trong ≤ 500 ms (nhiều lần, lấy lần chậm nhất)', async () => {
    const { home, projectDir } = await newHome();
    const server = await boot(home, { core: { renderer: new FakeRenderer({ concurrency: 2 }) } });
    await server.core.idle();
    const client = await connect(server.port);
    const frames = ['S01', 'S02', 'S03', 'S05', 'S06', 'S07', 'S08', 'S09'];
    const latencies: number[] = [];
    for (let round = 0; round < 16; round += 1) {
      const id = frames[round % frames.length] as string;
      const mark = client.mark();
      await appendFile(join(projectDir, `screens/${id}/index.html`), `\n<!-- lần ${round} -->\n`);
      const writtenAt = performance.now();
      const message = await client.waitFor('frame.changed', (data) => data.id === id, { from: mark, timeoutMs: 2000 });
      latencies.push(message.at - writtenAt);
      await server.core.idle();
    }
    const slowest = Math.max(...latencies);
    expect(latencies).toHaveLength(16);
    expect(slowest, `độ trễ (ms): ${latencies.map((l) => Math.round(l)).join(', ')}`).toBeLessThanOrEqual(500);
  }, 60_000);

  it('AC19: ghi đè cả file (ghi nguyên tử rename) cũng được nhận trong ≤ 500 ms', async () => {
    const { home, projectDir } = await newHome();
    const server = await boot(home, { core: { renderer: new FakeRenderer({ concurrency: 2 }) } });
    await server.core.idle();
    const client = await connect(server.port);
    const file = join(projectDir, 'screens/S06/index.html');
    const original = await readFile(file, 'utf8');
    const latencies: number[] = [];
    for (let round = 0; round < 8; round += 1) {
      const mark = client.mark();
      await writeFile(file, original.replace('</body>', `<!-- ghi đè ${round} --></body>`));
      const writtenAt = performance.now();
      const message = await client.waitFor('frame.changed', (data) => data.id === 'S06', { from: mark, timeoutMs: 2000 });
      latencies.push(message.at - writtenAt);
      await server.core.idle();
    }
    expect(Math.max(...latencies), `độ trễ (ms): ${latencies.map((l) => Math.round(l)).join(', ')}`).toBeLessThanOrEqual(500);
  }, 60_000);

  it('AC19: file không đổi nội dung thì không phát frame.changed', async () => {
    const { home, projectDir } = await newHome();
    const server = await boot(home, { core: { renderer: new FakeRenderer({ concurrency: 2 }) } });
    await server.core.idle();
    const client = await connect(server.port);
    const file = join(projectDir, 'screens/S02/index.html');
    const mark = client.mark();
    await writeFile(file, await readFile(file, 'utf8'));
    await sleep(500);
    expect(client.messages.slice(mark).filter((m) => m.event === 'frame.changed')).toEqual([]);
  });
});

describe('AC20: watcher → frame.changed → snapshot ≤ 3 s (Chromium thật)', () => {
  it('AC20: ảnh và kết quả kiểm của theme đang xem có trong ≤ 3 s, ở đường dẫn có phiên bản và theme', async () => {
    const { home, projectDir } = await newHome();
    const server = await boot(home);
    await server.core.idle();
    const client = await connect(server.port);

    for (const theme of ['light', 'dark'] as const) {
      client.send({ event: 'viewport.visible', data: { project: REF, frames: ['S03'], theme } });
      await sleep(100);
      const mark = client.mark();
      await appendFile(join(projectDir, 'screens/S03/index.html'), `\n<!-- ${theme} -->\n`);
      const writtenAt = performance.now();
      const changed = await client.waitFor('frame.changed', (data) => data.id === 'S03', { from: mark });
      const version = changed.data.version as string;
      const snapshot = await client.waitFor('frame.snapshot', (data) => data.id === 'S03' && data.version === version && data.theme === theme, { from: mark, timeoutMs: 3000 });
      const checks = await client.waitFor('frame.checks', (data) => data.id === 'S03' && data.version === version && data.theme === theme, { from: mark, timeoutMs: 3000 });
      const elapsed = Math.max(snapshot.at, checks.at) - writtenAt;
      expect(elapsed, `theme ${theme}`).toBeLessThanOrEqual(3000);
      expect(snapshot.data.levels).toContain('2x');

      const png = join(projectDir, '.studio', 'snapshots', 'S03', version, `${theme}@2x.png`);
      const bytes = await readFile(png);
      expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
      expect(bytes.length).toBeGreaterThan(1000);
      const result = FrameChecksSchema.parse(JSON.parse(await readFile(join(projectDir, '.studio', 'checks', 'S03', version, `${theme}.json`), 'utf8')));
      expect(result).toMatchObject({ frame: 'S03', version, theme });

      const viaRest = await http(server.port, `/api/projects/${REF}/frames/S03/checks?theme=${theme}`);
      expect(viaRest.json()).toMatchObject({ status: 'ready', version, theme });
      const image = await fetch(`http://127.0.0.1:${server.port}/snapshots/${REF}/S03/${version}/2x?theme=${theme}`);
      expect(image.status).toBe(200);
      expect(image.headers.get('content-type')).toBe('image/png');
    }
  }, 60_000);

  it('AC20: phiên bản đổi thì đường dẫn ảnh mới, ảnh phiên bản cũ vẫn còn; hai theme là hai file khác nhau', async () => {
    const { home, projectDir } = await newHome();
    const server = await boot(home);
    await server.core.idle();
    const client = await connect(server.port);
    const versions: string[] = [];
    for (let round = 0; round < 2; round += 1) {
      const mark = client.mark();
      await appendFile(join(projectDir, 'screens/S09/index.html'), `\n<!-- v${round} -->\n`);
      const changed = await client.waitFor('frame.changed', (data) => data.id === 'S09', { from: mark });
      versions.push(changed.data.version as string);
      await client.waitFor('frame.snapshot', (data) => data.id === 'S09' && data.version === versions[round] && data.theme === 'light', { from: mark, timeoutMs: 3000 });
    }
    expect(new Set(versions).size).toBe(2);
    for (const version of versions) {
      expect((await stat(join(projectDir, '.studio/snapshots/S09', version, 'light@2x.png'))).isFile()).toBe(true);
    }
    // Theme còn lại do việc nền: có ảnh ở đường dẫn riêng, tách khỏi theme sáng.
    const dark = join(projectDir, '.studio/snapshots/S09', versions[1] as string, 'dark@2x.png');
    await waitUntil(() => stat(dark).then(() => true, () => false), { timeoutMs: 5000, what: 'ảnh theme dark' });
    expect(await readFile(dark)).not.toEqual(await readFile(join(projectDir, '.studio/snapshots/S09', versions[1] as string, 'light@2x.png')));
  }, 60_000);
});

describe('AC21: sửa system/ hoặc tokens/ thì làm mới mọi frame, ưu tiên frame nhìn thấy và theme đang xem', () => {
  const setup = async () => {
    const made = await newHome();
    const renderer = new FakeRenderer({ concurrency: 1, delayMs: 30 });
    const server = await boot(made.home, { core: { renderer } });
    await server.core.idle();
    const client = await connect(server.port);
    client.send({ event: 'viewport.visible', data: { project: REF, frames: ['S05', 'S09'], theme: 'dark' } });
    await sleep(150);
    renderer.calls.length = 0;
    return { ...made, server, renderer, client };
  };

  it.each([
    ['system/base.css', '/* đổi system */'],
    ['tokens/tokens.json', null],
  ])('AC21: sửa %s thì mọi frame (cả hai theme) vào hàng đợi làm mới', async (rel, comment) => {
    const { projectDir, server, renderer } = await setup();
    const file = join(projectDir, rel);
    if (comment) await appendFile(file, `\n${comment}\n`);
    else await writeFile(file, JSON.stringify({ ...(JSON.parse(await readFile(file, 'utf8')) as object), $description: 'đổi tokens' }, null, 2));
    await waitUntil(() => renderer.calls.length > 0, { what: 'job đầu tiên' });
    await sleep(300);
    await server.core.idle();
    const seen = new Set(renderer.calls.map((call) => `${call.frame}|${call.theme}`));
    expect(seen.size).toBe(FRAME_COUNT * 2);
    expect(renderer.calls).toHaveLength(FRAME_COUNT * 2);
  }, 30_000);

  it('AC21: frame client báo qua viewport.visible và theme đang xem được chụp trước', async () => {
    const { projectDir, server, renderer } = await setup();
    await appendFile(join(projectDir, 'system/base.css'), '\n/* ưu tiên */\n');
    await waitUntil(() => renderer.calls.length > 0, { what: 'job đầu tiên' });
    await sleep(300);
    await server.core.idle();
    const order = renderer.calls.map((call) => `${call.frame}|${call.theme}`);
    expect(order).toHaveLength(FRAME_COUNT * 2);
    // Hai job đầu: đúng hai frame đang nhìn thấy, ở theme dark.
    expect(order.slice(0, 2).sort(), `thứ tự job: ${order.join(', ')}`).toEqual(['S05|dark', 'S09|dark']);
    // Sau đó là các frame khác ở theme đang xem (dark), cuối cùng mới tới theme còn lại (light).
    const rest = order.slice(2);
    const firstLight = rest.findIndex((entry) => entry.endsWith('|light'));
    expect(rest.slice(0, firstLight).every((entry) => entry.endsWith('|dark'))).toBe(true);
    expect(rest.slice(firstLight).every((entry) => entry.endsWith('|light'))).toBe(true);
    expect(firstLight).toBe(FRAME_COUNT - 2);
  }, 30_000);

  it('AC21: đổi theme đang xem sang light thì thứ tự ưu tiên theo light', async () => {
    const { projectDir, server, renderer, client } = await setup();
    client.send({ event: 'viewport.visible', data: { project: REF, frames: ['S01'], theme: 'light' } });
    await sleep(150);
    await appendFile(join(projectDir, 'system/components.css'), '\n/* theme sáng */\n');
    await waitUntil(() => renderer.calls.length > 0, { what: 'job đầu tiên' });
    await sleep(300);
    await server.core.idle();
    const order = renderer.calls.map((call) => `${call.frame}|${call.theme}`);
    expect(order[0]).toBe('S01|light');
    expect(order.slice(0, FRAME_COUNT).every((entry) => entry.endsWith('|light'))).toBe(true);
  }, 30_000);
});

describe('AC22: JSON sai hoặc ghi dở thì giữ bản hợp lệ và báo lỗi', () => {
  const screenJson = 'screens/S07/screen.json';
  const setup = async () => {
    const made = await newHome();
    const server = await boot(made.home, { core: { renderer: new FakeRenderer({ concurrency: 2 }) } });
    await server.core.idle();
    const client = await connect(server.port);
    const original = await readFile(join(made.projectDir, screenJson), 'utf8');
    const canvasName = async () => {
      const canvas = (await http(server.port, `/api/projects/${REF}/canvas`)).json<{ errors: unknown[]; pages: Array<{ frames: Array<{ id: string; name: string }> }> }>();
      return { name: canvas.pages.flatMap((p) => p.frames).find((f) => f.id === 'S07')?.name, errors: canvas.errors };
    };
    const projectErrors = async () => (await http(server.port, `/api/workspaces/${REF.split('/')[0]}/projects`)).json<Array<{ errors: unknown[] }>>()[0]?.errors;
    return { ...made, server, client, original, canvasName, projectErrors };
  };

  it.each([
    ['ghi dở (JSON cụt)', (original: string) => original.slice(0, Math.floor(original.length / 2)), ''],
    ['không qua schema (name là số)', (original: string) => JSON.stringify({ ...(JSON.parse(original) as object), name: 123 }), 'name'],
    ['không qua schema (thiếu trường, thừa trường)', (original: string) => JSON.stringify({ ...(JSON.parse(original) as object), status: 'xong', lạ: true }), ''],
  ])('AC22: %s: giữ bản hợp lệ, REST trả bản đó kèm lỗi, WS phát lỗi, sửa lại thì xoá lỗi', async (_name, corrupt, expectedPath) => {
    const { projectDir, server, client, original, canvasName, projectErrors } = await setup();
    expect(await canvasName()).toEqual({ name: 'Làm bài thi', errors: [] });

    const mark = client.mark();
    await writeFile(join(projectDir, screenJson), corrupt(original));

    const event = await client.waitFor('project.error', (data) => data.errors.length > 0, { from: mark });
    expect(event.data.project).toBe(REF);
    for (const error of event.data.errors as Array<{ file: string; path: string; message: string }>) {
      expect(error.file).toBe(screenJson);
      expect(error.path).toEqual(expect.any(String));
      expect(error.message.length).toBeGreaterThan(0);
    }
    if (expectedPath) expect(event.data.errors.map((e: { path: string }) => e.path)).toContain(expectedPath);

    // REST: bản hợp lệ gần nhất + danh sách lỗi.
    const afterBreak = await canvasName();
    expect(afterBreak.name).toBe('Làm bài thi');
    expect(afterBreak.errors).toEqual(event.data.errors);
    expect(await projectErrors()).toEqual(event.data.errors);
    // S07 vẫn còn trong canvas, các frame khác không bị ảnh hưởng.
    const frames = (await http(server.port, `/api/projects/${REF}/canvas`)).json<{ pages: Array<{ frames: unknown[] }> }>().pages.flatMap((p) => p.frames);
    expect(frames).toHaveLength(FRAME_COUNT);

    // Sửa lại cho đúng: lỗi được xoá.
    const fixedMark = client.mark();
    await writeFile(join(projectDir, screenJson), original);
    const cleared = await client.waitFor('project.error', (data) => data.errors.length === 0, { from: fixedMark });
    expect(cleared.data).toEqual({ project: REF, errors: [] });
    expect(await canvasName()).toEqual({ name: 'Làm bài thi', errors: [] });
    expect(await projectErrors()).toEqual([]);
    expect(server.port).toBeGreaterThan(0);
  }, 30_000);

  it('AC22: sửa JSON thành bản hợp lệ mới thì index dùng bản mới', async () => {
    const { projectDir, client, original, canvasName } = await setup();
    const mark = client.mark();
    await writeFile(join(projectDir, screenJson), JSON.stringify({ ...(JSON.parse(original) as object), name: 'Làm bài thi (đổi)' }, null, 2));
    await client.waitFor('project.updated', () => true, { from: mark });
    expect(await canvasName()).toEqual({ name: 'Làm bài thi (đổi)', errors: [] });
  }, 30_000);

  it('AC22: project.json sai thì project vẫn trả về bản hợp lệ gần nhất kèm lỗi', async () => {
    const { projectDir, server, client } = await setup();
    const mark = client.mark();
    await writeFile(join(projectDir, 'project.json'), '{ "schemaVersion": 1, "slug": ');
    const event = await client.waitFor('project.error', (data) => data.errors.length > 0, { from: mark });
    expect(event.data.errors[0]).toMatchObject({ file: 'project.json' });
    const list = (await http(server.port, '/api/workspaces/starnest/projects')).json<Array<{ name: string; errors: unknown[] }>>();
    expect(list[0]).toMatchObject({ name: 'Học lái ô tô' });
    expect(list[0]?.errors.length).toBeGreaterThan(0);
  }, 30_000);
});

describe('AC23: frame hỏng không ảnh hưởng frame khác (Chromium thật)', () => {
  it('AC23: frame treo, ném lỗi, thiếu file chỉ sinh lỗi của riêng frame đó; frame khác vẫn chụp được; pool không chết', async () => {
    const { home, projectDir } = await newHome();
    await writeFile(join(projectDir, 'screens/S08/index.html'), '<!doctype html><html><body><script>while(true){}</script></body></html>');
    await writeFile(join(projectDir, 'screens/S09/index.html'), '<!doctype html><html><body><script>throw new Error("boom")</script></body></html>');
    await rm(join(projectDir, 'screens/S06/index.html'));
    const broken = new Set(['S06', 'S08', 'S09']);

    const server = await boot(home, { core: { rendererOptions: { jobTimeoutMs: 2500 } } });
    const status = async (id: string, theme = 'light') =>
      (await http(server.port, `/api/projects/${REF}/frames/${encodeURIComponent(id)}/checks?theme=${theme}`)).json<{ status: string; error?: { code: string; file: string; message: string } }>();
    const ids = (await http(server.port, `/api/projects/${REF}/canvas`)).json<{ pages: Array<{ frames: Array<{ id: string }> }> }>().pages.flatMap((p) => p.frames.map((f) => f.id));
    expect(ids).toHaveLength(FRAME_COUNT);

    await server.core.idle();
    const results = new Map<string, Awaited<ReturnType<typeof status>>>();
    for (const id of ids) results.set(id, await status(id));

    for (const id of ids) {
      const result = results.get(id);
      if (broken.has(id)) expect(result?.status, id).toBe('error');
      else expect(result?.status, id).toBe('ready');
    }
    expect(results.get('S06')?.error).toMatchObject({ code: 'FILE_MISSING', file: 'screens/S06/index.html' });
    expect(results.get('S08')?.error).toMatchObject({ code: 'RENDER_TIMEOUT', file: 'screens/S08/index.html' });
    expect(results.get('S09')?.error).toMatchObject({ code: expect.stringMatching(/^RENDER_/), file: 'screens/S09/index.html' });
    for (const id of broken) expect(Object.keys(results.get(id)?.error ?? {}).sort()).toEqual(['code', 'file', 'message']);

    // Bản ghi lỗi cũng hiện ở canvas, chỉ ở đúng frame hỏng.
    const canvas = (await http(server.port, `/api/projects/${REF}/canvas`)).json<{ pages: Array<{ frames: Array<{ id: string; error: unknown }> }> }>();
    for (const frame of canvas.pages.flatMap((p) => p.frames)) expect(frame.error !== null, frame.id).toBe(broken.has(frame.id));

    // Pool còn sống: sửa một frame lành vẫn được chụp.
    const client = await connect(server.port);
    const mark = client.mark();
    await appendFile(join(projectDir, 'screens/S01/index.html'), '\n<!-- sau lỗi -->\n');
    await client.waitFor('frame.snapshot', (data) => data.id === 'S01', { from: mark, timeoutMs: 5000 });

    // Sửa lại frame hỏng thì hết lỗi.
    const fixMark = client.mark();
    await writeFile(join(projectDir, 'screens/S09/index.html'), '<!doctype html><html><body><p data-node="S09.ok">ổn</p></body></html>');
    await client.waitFor('frame.snapshot', (data) => data.id === 'S09' && data.theme === 'light', { from: fixMark, timeoutMs: 5000 });
    expect((await status('S09')).status).toBe('ready');
  }, 120_000);
});
