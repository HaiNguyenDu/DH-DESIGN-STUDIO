import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Comment, CommentsResponse } from '@studio/contract';
import { REF, WS, FakeRenderer, WsClient, boot, cleanup, http, makeHome, sleep, stopAll, waitUntil, type HttpResult } from './harness.js';
import type { RunningServer } from '../src/main.js';

const FIXTURE_ID = '01JB4A7Q3V8N2M5K6R9T0XYZ4B';
const OTHER_ID = '01JB4B2X5W9P3N6M7Q8R1STV0E';
const ANCHOR = { node: 'S07.next', offset: { x: 0.25, y: 0.5 }, framePoint: { x: 70, y: 130 }, textQuote: 'Câu tiếp' };
const NODES = {
  S07: { rect: { x: 0, y: 0, width: 360, height: 800 }, text: '' },
  'S07.next': { rect: { x: 20, y: 100, width: 200, height: 60 }, text: 'Câu tiếp' },
};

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

const api = (path: string, init?: Parameters<typeof http>[2]) => http(server.port, path, init);
const commentsUrl = `/api/projects/${REF}/comments`;
const issuePaths = (res: HttpResult) => res.json<{ issues: Array<{ path: unknown[] }> }>().issues.map((issue) => issue.path);
const list = async (query = '') => (await api(`${commentsUrl}${query}`)).json<CommentsResponse>();
const frameVersion = async (frame: string) => (await api(`/api/projects/${REF}/frames/${frame}/checks`)).json<{ version: string }>().version;
const create = async (body: unknown = { frame: 'S07', anchor: ANCHOR, body: 'Nút này lệch' }, headers?: Record<string, string>) =>
  api(commentsUrl, { method: 'POST', body, ...(headers && { headers }) });
const make = async () => (await create()).json<Comment>();
const commentFile = (id: string) => join(dir, 'comments', `${id}.json`);
const readComment = async (id: string) => JSON.parse(await readFile(commentFile(id), 'utf8')) as Comment;
const count = (client: WsClient, event: string, id: string, from = 0) => client.messages.slice(from).filter((m) => m.event === event && m.data.id === id).length;

beforeAll(async () => {
  process.env.STUDIO_USER_NAME = 'Hải Test';
  const made = await makeHome();
  home = made.home;
  dir = made.projectDir;
  renderer = new FakeRenderer({ concurrency: 2 });
  renderer.nodes = NODES;
  server = await boot(home, { core: { renderer } });
  await server.core.idle();
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});
afterAll(async () => {
  delete process.env.STUDIO_USER_NAME;
  await stopAll();
  await cleanup(home);
});

describe('AC28: GET comments và pins (AC20)', () => {
  it('trả { comments, pins } với pins theo id, giải neo trên bản đồ node của phiên bản hiện tại', async () => {
    const body = await list();
    expect(body.comments.map((comment) => comment.id)).toEqual([FIXTURE_ID, OTHER_ID]);
    expect(Object.keys(body.pins).sort()).toEqual([FIXTURE_ID, OTHER_ID]);
    // offset 0.62, 0.4 trong hộp 200x60 tại (20, 100)
    expect(body.pins[FIXTURE_ID]).toEqual({ point: { x: 144, y: 124 }, via: 'node', changed: false, pending: false });
  });

  it('node và chữ đều không còn thì via point, changed true', async () => {
    expect(await list()).toMatchObject({ pins: { [OTHER_ID]: { via: 'point', changed: true, pending: false, point: { x: 120, y: 700 } } } });
  });

  it('theme không có thì 400 kèm issues[].path', async () => {
    const res = await api(`${commentsUrl}?theme=sepia`);
    expect(res.status).toBe(400);
    expect(issuePaths(res)).toContainEqual(['theme']);
  });

  it('project không có thì 404', async () => {
    expect((await api(`/api/projects/${WS}/khong-co/comments`)).status).toBe(404);
  });

  it('chưa có bản đồ node thì via point, changed false, pending true', async () => {
    const version = await frameVersion('S07');
    const file = join(dir, '.studio/nodes/S07', version, 'light.json');
    const saved = await readFile(file, 'utf8');
    await rm(file);
    try {
      expect((await list()).pins[FIXTURE_ID]).toEqual({ point: { x: 255, y: 842 }, via: 'point', changed: false, pending: true });
    } finally {
      await writeFile(file, saved);
    }
    expect((await list()).pins[FIXTURE_ID]?.via).toBe('node');
  });

  it('pins tính riêng theo theme được hỏi', async () => {
    const version = await frameVersion('S07');
    const file = join(dir, '.studio/nodes/S07', version, 'dark.json');
    const saved = await readFile(file, 'utf8');
    await rm(file);
    try {
      expect((await list('?theme=dark')).pins[FIXTURE_ID]?.pending).toBe(true);
      expect((await list('?theme=light')).pins[FIXTURE_ID]?.pending).toBe(false);
    } finally {
      await writeFile(file, saved);
    }
  });
});

describe('AC28: POST comments', () => {
  it('tạo thread: 201, người viết human từ STUDIO_USER_NAME, ghi file nguyên tử, frameVersion hiện tại', async () => {
    const res = await create();
    expect(res.status).toBe(201);
    const comment = res.json<Comment>();
    expect(comment).toMatchObject({
      project: REF,
      frame: 'S07',
      frameVersion: await frameVersion('S07'),
      anchor: ANCHOR,
      status: 'open',
      createdBy: { kind: 'human', name: 'Hải Test' },
      messages: [{ author: { kind: 'human', name: 'Hải Test' }, body: 'Nút này lệch' }],
    });
    expect(comment).not.toHaveProperty('resolution');
    expect(await readComment(comment.id)).toEqual(comment);
    expect((await list()).comments.map((c) => c.id)).toContain(comment.id);
  });

  it('thiếu STUDIO_USER_NAME thì lấy tên tài khoản hệ điều hành', async () => {
    delete process.env.STUDIO_USER_NAME;
    try {
      const comment = (await create()).json<Comment>();
      expect(comment.createdBy.kind).toBe('human');
      expect(comment.createdBy.name).not.toBe('Hải Test');
      expect(comment.createdBy.name.length).toBeGreaterThan(0);
    } finally {
      process.env.STUDIO_USER_NAME = 'Hải Test';
    }
  });

  it('body sai schema thì 400 kèm issues[].path và không ghi file', async () => {
    const before = (await list()).comments.length;
    const missing = await create({ frame: 'S07', anchor: ANCHOR });
    expect(missing.status).toBe(400);
    expect(issuePaths(missing)).toContainEqual(['body']);
    const badAnchor = await create({ frame: 'S07', anchor: { ...ANCHOR, offset: { x: 2, y: 0.5 } }, body: 'x' });
    expect(badAnchor.status).toBe(400);
    expect(issuePaths(badAnchor)).toContainEqual(['anchor', 'offset', 'x']);
    const empty = await create({ frame: 'S07', anchor: ANCHOR, body: '   ' });
    expect(empty.status).toBe(400);
    expect(issuePaths(empty)).toContainEqual(['body']);
    expect((await list()).comments).toHaveLength(before);
  });

  it('frame không có thì 404; project không có thì 404', async () => {
    expect((await create({ frame: 'S99', anchor: ANCHOR, body: 'x' })).status).toBe(404);
    expect((await api(`/api/projects/${WS}/khong-co/comments`, { method: 'POST', body: { frame: 'S07', anchor: ANCHOR, body: 'x' } })).status).toBe(404);
  });
});

describe('AC28: POST messages', () => {
  it('thêm message vào cuối thread, 201', async () => {
    const { id } = await make();
    const res = await api(`${commentsUrl}/${id}/messages`, { method: 'POST', body: { body: 'Đã thấy' } });
    expect(res.status).toBe(201);
    const comment = res.json<Comment>();
    expect(comment.messages.map((m) => m.body)).toEqual(['Nút này lệch', 'Đã thấy']);
    expect(await readComment(id)).toEqual(comment);
  });

  it('body rỗng thì 400, id không có thì 404, id sai dạng thì 400', async () => {
    const { id } = await make();
    const empty = await api(`${commentsUrl}/${id}/messages`, { method: 'POST', body: { body: '' } });
    expect(empty.status).toBe(400);
    expect(issuePaths(empty)).toContainEqual(['body']);
    expect((await api(`${commentsUrl}/01ZZZZZZZZZZZZZZZZZZZZZZZZ/messages`, { method: 'POST', body: { body: 'x' } })).status).toBe(404);
    const badId = await api(`${commentsUrl}/khong-phai-ulid/messages`, { method: 'POST', body: { body: 'x' } });
    expect(badId.status).toBe(400);
    expect(issuePaths(badId)).toContainEqual(['id']);
  });

  it('ghi tuần tự theo từng comment: 12 trả lời song song đều còn trong file', async () => {
    const { id } = await make();
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => api(`${commentsUrl}/${id}/messages`, { method: 'POST', body: { body: `trả lời ${i}` } })));
    expect(results.map((r) => r.status)).toEqual(Array(12).fill(201));
    const bodies = (await readComment(id)).messages.map((m) => m.body);
    expect(bodies).toHaveLength(13);
    expect(new Set(bodies).size).toBe(13);
  });

  it('agent trả lời qua API được ghi với author.kind agent', async () => {
    const { id } = await make();
    const res = await api(`${commentsUrl}/${id}/messages`, { method: 'POST', body: { body: 'Đã sửa' }, headers: { 'x-studio-actor': 'agent:designer-theory' } });
    expect(res.json<Comment>().messages[1]?.author).toEqual({ kind: 'agent', name: 'designer-theory' });
  });
});

describe('AC27: PATCH trạng thái', () => {
  const patch = (id: string, body: unknown, headers?: Record<string, string>) => api(`${commentsUrl}/${id}`, { method: 'PATCH', body, ...(headers && { headers }) });
  const agent = { 'x-studio-actor': 'agent:designer-theory' };

  it('human đặt closed: ghi resolution { status, by, at, frameVersion hiện tại }', async () => {
    const { id } = await make();
    const res = await patch(id, { status: 'closed' });
    expect(res.status).toBe(200);
    const comment = res.json<Comment>();
    expect(comment.status).toBe('closed');
    expect(comment.resolution).toEqual({ status: 'closed', by: { kind: 'human', name: 'Hải Test' }, at: expect.any(String), frameVersion: await frameVersion('S07') });
    expect(await readComment(id)).toEqual(comment);
  });

  it('agent đặt closed thì 403 và file không đổi', async () => {
    const { id } = await make();
    const before = await readFile(commentFile(id), 'utf8');
    const res = await patch(id, { status: 'closed' }, agent);
    expect(res.status).toBe(403);
    expect(res.json()).toMatchObject({ statusCode: 403, code: 'COMMENT_FORBIDDEN' });
    expect(await readFile(commentFile(id), 'utf8')).toBe(before);
  });

  it('wontfix thiếu reason thì 400, file không đổi', async () => {
    const { id } = await make();
    const before = await readFile(commentFile(id), 'utf8');
    for (const body of [{ status: 'wontfix' }, { status: 'wontfix', reason: '   ' }]) {
      const res = await patch(id, body, agent);
      expect(res.status).toBe(400);
    }
    expect(await readFile(commentFile(id), 'utf8')).toBe(before);
  });

  it('wontfix có reason: thêm một message và ghi resolution', async () => {
    const { id } = await make();
    const comment = (await patch(id, { status: 'wontfix', reason: 'Theo brief' }, agent)).json<Comment>();
    expect(comment.messages).toHaveLength(2);
    expect(comment.messages[1]).toMatchObject({ author: { kind: 'agent', name: 'designer-theory' }, body: 'Theo brief' });
    expect(comment.resolution).toMatchObject({ status: 'wontfix', by: { kind: 'agent', name: 'designer-theory' } });
  });

  it('fixed ghi resolution; open xoá resolution', async () => {
    const { id } = await make();
    expect((await patch(id, { status: 'fixed' }, agent)).json<Comment>().resolution?.status).toBe('fixed');
    const reopened = (await patch(id, { status: 'open' })).json<Comment>();
    expect(reopened.status).toBe('open');
    expect(reopened).not.toHaveProperty('resolution');
    expect(await readComment(id)).not.toHaveProperty('resolution');
  });

  it('trạng thái lạ hoặc trường thừa thì 400 kèm issues[].path; id không có thì 404', async () => {
    const { id } = await make();
    const bad = await patch(id, { status: 'done' });
    expect(bad.status).toBe(400);
    expect(issuePaths(bad)).toContainEqual(['status']);
    expect((await patch(id, { status: 'open', extra: 1 })).status).toBe(400);
    expect((await patch('01ZZZZZZZZZZZZZZZZZZZZZZZZ', { status: 'open' })).status).toBe(404);
  });
});

describe('AC29: sự kiện comment.*', () => {
  const QUIET_MS = 700;

  it('tạo qua API: đúng một comment.created, không lặp khi watcher bắt lại', async () => {
    const client = await connect();
    const mark = client.mark();
    const { id } = await make();
    await client.waitFor('comment.created', (data) => data.id === id, { from: mark });
    await sleep(QUIET_MS);
    expect(count(client, 'comment.created', id, mark)).toBe(1);
    expect(count(client, 'comment.updated', id, mark)).toBe(0);
    expect(client.messages.find((m) => m.event === 'comment.created' && m.data.id === id)?.data).toEqual({ project: REF, id });
  });

  it('trả lời và đổi trạng thái qua API: mỗi lần đúng một comment.updated', async () => {
    const { id } = await make();
    await sleep(QUIET_MS);
    const client = await connect();
    const mark = client.mark();
    await api(`${commentsUrl}/${id}/messages`, { method: 'POST', body: { body: 'Trả lời' } });
    await client.waitFor('comment.updated', (data) => data.id === id, { from: mark });
    await sleep(QUIET_MS);
    expect(count(client, 'comment.updated', id, mark)).toBe(1);

    const second = client.mark();
    await api(`${commentsUrl}/${id}`, { method: 'PATCH', body: { status: 'fixed' } });
    await client.waitFor('comment.updated', (data) => data.id === id, { from: second });
    await sleep(QUIET_MS);
    expect(count(client, 'comment.updated', id, second)).toBe(1);
    expect(count(client, 'comment.created', id, mark)).toBe(0);
  });

  it('agent ghi tay thêm một message thì client nhận comment.updated trong ≤ 1 s, đúng một lần', async () => {
    const { id } = await make();
    await sleep(QUIET_MS);
    const client = await connect();
    const current = await readComment(id);
    current.messages.push({ id: '01JB4A7Q3V8N2M5K6R9T0XYZ9Z', author: { kind: 'agent', name: 'designer-theory' }, body: 'Đã sửa tay', at: new Date().toISOString() });
    const mark = client.mark();
    const started = performance.now();
    await writeFile(commentFile(id), `${JSON.stringify(current, null, 2)}\n`);
    const message = await client.waitFor('comment.updated', (data) => data.id === id, { from: mark });
    expect(message.at - started).toBeLessThanOrEqual(1000);
    await sleep(QUIET_MS);
    expect(count(client, 'comment.updated', id, mark)).toBe(1);
    expect((await list()).comments.find((c) => c.id === id)?.messages.at(-1)?.body).toBe('Đã sửa tay');
  });

  it('agent ghi tay một file comment mới thì nhận đúng một comment.created', async () => {
    const client = await connect();
    const source = await readComment(FIXTURE_ID);
    const id = '01JB4C000000000000000HAND1';
    await mkdir(join(dir, 'comments'), { recursive: true });
    const mark = client.mark();
    await writeFile(commentFile(id), JSON.stringify({ ...source, id, status: 'open', resolution: undefined }));
    await client.waitFor('comment.created', (data) => data.id === id, { from: mark });
    await sleep(QUIET_MS);
    expect(count(client, 'comment.created', id, mark)).toBe(1);
  });

  it('ghi lại đúng nội dung cũ không phát gì', async () => {
    const { id } = await make();
    await sleep(QUIET_MS);
    const client = await connect();
    const mark = client.mark();
    await writeFile(commentFile(id), `${JSON.stringify(await readComment(id))}\n`);
    await sleep(QUIET_MS);
    expect(count(client, 'comment.updated', id, mark) + count(client, 'comment.created', id, mark)).toBe(0);
  });

  it('file sai schema: giữ bản hợp lệ gần nhất, phát project.error; sửa lại thì project.error rỗng và comment.updated', async () => {
    const { id } = await make();
    await sleep(QUIET_MS);
    const client = await connect();
    const good = await readComment(id);
    const mark = client.mark();
    await writeFile(commentFile(id), JSON.stringify({ ...good, status: 'bogus' }));
    const error = await client.waitFor('project.error', (data) => data.project === REF && data.errors.length > 0, { from: mark });
    expect(error.data.errors[0]).toMatchObject({ file: `comments/${id}.json` });
    expect((await list()).comments.find((c) => c.id === id)).toEqual(good);
    expect(count(client, 'comment.updated', id, mark)).toBe(0);

    const fixed = client.mark();
    await writeFile(commentFile(id), JSON.stringify({ ...good, messages: [...good.messages, { ...good.messages[0], id: '01JB4A7Q3V8N2M5K6R9T0XYZ8Y', body: 'Sửa lại' }] }));
    await client.waitFor('project.error', (data) => data.project === REF && data.errors.length === 0, { from: fixed });
    await client.waitFor('comment.updated', (data) => data.id === id, { from: fixed });
  });

  it('API ghi sau khi agent sửa tay (watcher chưa báo) thì không mất message của agent', async () => {
    const { id } = await make();
    await sleep(QUIET_MS);
    const current = await readComment(id);
    current.messages.push({ id: '01JB4A7Q3V8N2M5K6R9T0XYZ7X', author: { kind: 'agent', name: 'a' }, body: 'tay', at: new Date().toISOString() });
    await writeFile(commentFile(id), JSON.stringify(current));
    await api(`${commentsUrl}/${id}/messages`, { method: 'POST', body: { body: 'api' } });
    expect((await readComment(id)).messages.map((m) => m.body)).toEqual(['Nút này lệch', 'tay', 'api']);
  });
});

describe('AC3: mức ảnh và sự kiện frame.snapshot', () => {
  it('frame.snapshot có levels [2x, 1x, 0.25x]', async () => {
    const client = await connect();
    const mark = client.mark();
    await writeFile(join(dir, 'screens/S02/index.html'), `${await readFile(join(dir, 'screens/S02/index.html'), 'utf8')}\n<!-- mức ảnh -->\n`);
    const message = await client.waitFor('frame.snapshot', (data) => data.id === 'S02', { from: mark });
    expect(message.data.levels).toEqual(['2x', '1x', '0.25x']);
  });

  it('1x và 0.25x trả image/webp khi có file; level khác trả 400; thiếu file 404', async () => {
    const version = await waitUntil(async () => frameVersion('S01'));
    const folder = join(dir, '.studio/snapshots/S01', version);
    const url = (level: string) => `/snapshots/${REF}/S01/${version}/${level}`;
    const one = await api(url('1x'));
    expect(one.status).toBe(200);
    expect(one.headers['content-type']).toBe('image/webp');
    // Render đã ghi đủ ba mức; xoá một mức thì mức đó 404.
    await rm(join(folder, 'light@0.25x.webp'));
    expect((await api(url('0.25x'))).status).toBe(404);
    await writeFile(join(folder, 'light@0.25x.webp'), Buffer.from('RIFF....WEBP'));
    expect((await api(url('0.25x'))).headers['content-type']).toBe('image/webp');
    expect((await api(url('2x'))).headers['content-type']).toBe('image/png');
    const bad = await api(url('0.5x'));
    expect(bad.status).toBe(400);
    expect(issuePaths(bad)).toContainEqual(['level']);
  });
});

describe('AC20: cache render chỉ đủ khi có ảnh, checks và nodes', () => {
  const file = () => join(dir, 'screens/S03/index.html');
  const callsFor = (frame: string) => renderer.calls.filter((call) => call.frame === frame).length;

  it('quay lại phiên bản đã có đủ ba file thì không render lại; thiếu nodes thì render lại', async () => {
    const original = await readFile(file(), 'utf8');
    const edited = `${original}\n<!-- cache nodes -->\n`;
    const client = await connect();
    const settle = async (content: string, mark: number) => {
      await writeFile(file(), content);
      await client.waitFor('frame.checks', (data) => data.id === 'S03' && data.theme === 'dark', { from: mark });
      await server.core.idle();
      return (await api(`/api/projects/${REF}/frames/S03/checks`)).json<{ version: string }>().version;
    };

    const original1 = await frameVersion('S03');
    const edited1 = await settle(edited, client.mark());
    expect(edited1).not.toBe(original1);

    // v1 còn đủ ảnh, checks, nodes: lấy từ cache, chỉ phát lại sự kiện.
    const before = callsFor('S03');
    expect(await settle(original, client.mark())).toBe(original1);
    expect(callsFor('S03')).toBe(before);

    // v2 mất nodes: cache không đủ, phải render lại cả hai theme.
    await rm(join(dir, '.studio/nodes/S03', edited1, 'light.json'));
    await rm(join(dir, '.studio/nodes/S03', edited1, 'dark.json'));
    expect(await settle(edited, client.mark())).toBe(edited1);
    expect(callsFor('S03')).toBe(before + 2);
    expect((await readFile(join(dir, '.studio/nodes/S03', edited1, 'light.json'), 'utf8')).includes('S03')).toBe(true);
  });
});
