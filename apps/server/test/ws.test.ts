import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { appendFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REF, WS, FakeRenderer, WsClient, boot, cleanup, http, makeHome, sleep, stopAll } from './harness.js';
import type { RunningServer } from '../src/main.js';

let home: string;
let dir: string;
let server: RunningServer;
let renderer: FakeRenderer;
const clients: WsClient[] = [];
const connect = async () => {
  const client = await WsClient.connect(server.port);
  clients.push(client);
  return client;
};

beforeAll(async () => {
  const made = await makeHome();
  home = made.home;
  dir = made.projectDir;
  renderer = new FakeRenderer({ concurrency: 1, delayMs: 15 });
  server = await boot(home, { core: { renderer } });
  await server.core.idle();
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

describe('AC16: WS /ws trên 4317', () => {
  it('AC16: mọi tin có dạng {event, data}', async () => {
    const client = await connect();
    await http(server.port, `/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'Dạng tin dự án' } });
    await client.waitFor('project.created');
    await appendFile(join(dir, 'screens/S01/index.html'), '\n<!-- dạng tin -->\n');
    await client.waitFor('frame.checks', (data) => data.id === 'S01');
    expect(client.messages.length).toBeGreaterThan(0);
    for (const message of client.messages) {
      expect(Object.keys(JSON.parse(message.raw) as object).sort()).toEqual(['data', 'event']);
      expect(message.data).toEqual(expect.any(Object));
    }
  });

  it('AC16: project.created { project, name } khi tạo project', async () => {
    const client = await connect();
    const mark = client.mark();
    const res = await http(server.port, `/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'Sự kiện tạo' } });
    expect(res.status).toBe(201);
    const message = await client.waitFor('project.created', (data) => data.project === `${WS}/su-kien-tao`, { from: mark });
    expect(message.data).toEqual({ project: `${WS}/su-kien-tao`, name: 'Sự kiện tạo' });
  });

  it('AC16: project.updated { project } khi đổi tên project', async () => {
    const client = await connect();
    const mark = client.mark();
    await http(server.port, `/api/projects/${REF}`, { method: 'PATCH', body: { name: 'Tên mới qua WS' } });
    const message = await client.waitFor('project.updated', (data) => data.project === REF, { from: mark });
    expect(message.data).toEqual({ project: REF });
  });

  it('AC16: frame.changed { project, id, version } rồi frame.snapshot { levels } và frame.checks { counts } khi sửa frame', async () => {
    const client = await connect();
    const mark = client.mark();
    await appendFile(join(dir, 'screens/S03/index.html'), '\n<!-- ws -->\n');
    const changed = await client.waitFor('frame.changed', (data) => data.id === 'S03', { from: mark });
    expect(changed.data).toEqual({ project: REF, id: 'S03', version: expect.stringMatching(/^[0-9a-f]{12}$/) });
    const version = changed.data.version as string;
    const snapshot = await client.waitFor('frame.snapshot', (data) => data.id === 'S03' && data.version === version, { from: mark });
    expect(snapshot.data).toEqual({ project: REF, id: 'S03', version, theme: 'light', levels: ['2x', '1x', '0.25x'] });
    const checks = await client.waitFor('frame.checks', (data) => data.id === 'S03' && data.version === version, { from: mark });
    expect(checks.data).toEqual({ project: REF, id: 'S03', version, theme: 'light', counts: { block: 0, should: 0, hint: 0 } });
  });

  it('AC16: frame.error { code, file, message } khi frame mất file', async () => {
    const client = await connect();
    const mark = client.mark();
    await rm(join(dir, 'screens/S04/index.html'));
    const message = await client.waitFor('frame.error', (data) => data.id === 'S04', { from: mark });
    expect(message.data).toMatchObject({ project: REF, id: 'S04', code: 'FILE_MISSING', file: 'screens/S04/index.html', message: expect.any(String) });
  });

  it('AC16: project.error { project, errors[] } khi JSON sai', async () => {
    const client = await connect();
    const mark = client.mark();
    await writeFile(join(dir, 'screens/S02/screen.json'), '{"schemaVersion": 1, "code": ');
    const message = await client.waitFor('project.error', (data) => data.errors.length > 0, { from: mark });
    expect(message.data.project).toBe(REF);
    expect(message.data.errors[0]).toMatchObject({ file: 'screens/S02/screen.json', path: expect.any(String), message: expect.any(String) });
  });

  it('AC16: server.busy { queue } khi hàng đợi renderer đầy', async () => {
    const client = await connect();
    const mark = client.mark();
    await appendFile(join(dir, 'system/base.css'), '\n/* busy */\n');
    const message = await client.waitFor('server.busy', (data) => data.queue > 0, { from: mark });
    expect(message.data).toEqual({ queue: expect.any(Number) });
    await server.core.idle();
  });

  it('AC16: client gửi viewport.visible hợp lệ: kết nối giữ mở, không có phản hồi lỗi', async () => {
    const client = await connect();
    const mark = client.mark();
    client.send({ event: 'viewport.visible', data: { frames: ['S01', 'S02'] } });
    client.send({ event: 'viewport.visible', data: { frames: ['S01'], project: REF, theme: 'dark' } });
    await sleep(150);
    expect(client.open).toBe(true);
    expect(client.messages.slice(mark).filter((m) => m.event === 'exception' || m.event === 'error')).toEqual([]);
  });

  it('AC16: viewport.visible sai schema không làm sập kết nối', async () => {
    const client = await connect();
    client.send({ event: 'viewport.visible', data: { frames: 'S01' } });
    client.send({ event: 'viewport.visible', data: { frames: ['sai id'], extra: 1 } });
    client.send({ event: 'viewport.visible' });
    await sleep(150);
    expect(client.open).toBe(true);
    const mark = client.mark();
    await http(server.port, `/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'Sau viewport sai' } });
    await client.waitFor('project.created', (data) => data.name === 'Sau viewport sai', { from: mark });
  });

  it('AC16: event lạ và tin không phải JSON bị bỏ qua, kết nối vẫn mở và vẫn nhận sự kiện sau đó', async () => {
    const client = await connect();
    const other = await connect();
    for (const message of [{ event: 'khong.biet', data: { a: 1 } }, { event: 'frame.changed', data: {} }, { data: 1 }, [1, 2], 42, null, 'không phải json', '{"event":', '']) {
      client.send(message as never);
    }
    await sleep(150);
    expect(client.open).toBe(true);
    expect(other.open).toBe(true);
    const mark = client.mark();
    await http(server.port, `/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'Sau event lạ' } });
    await client.waitFor('project.created', (data) => data.name === 'Sau event lạ', { from: mark });
    await other.waitFor('project.created', (data) => data.name === 'Sau event lạ');
  });

  it('AC16: sự kiện phát tới mọi client đang kết nối', async () => {
    const [a, b] = [await connect(), await connect()];
    const marks = [a.mark(), b.mark()];
    await http(server.port, `/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'Phát chung' } });
    await a.waitFor('project.created', (d) => d.name === 'Phát chung', { from: marks[0] });
    await b.waitFor('project.created', (d) => d.name === 'Phát chung', { from: marks[1] });
  });

  it('AC16: WS chỉ ở /ws trên 4317: path khác và cổng 4318 không bắt tay', async () => {
    await expect(WsClient.connect(server.port, {}, '/khac')).rejects.toBeTruthy();
    await expect(WsClient.connect(server.framePort)).rejects.toBeTruthy();
  });
});
