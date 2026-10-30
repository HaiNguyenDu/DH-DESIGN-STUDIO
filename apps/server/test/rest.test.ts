import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT, REF, WS, FRAME_COUNT, FakeRenderer, WsClient, boot, cleanup, http, makeHome, stopAll, type HttpResult, waitUntil } from './harness.js';
import type { RunningServer } from '../src/main.js';

let home: string;
let dir: string;
let server: RunningServer;
let renderer: FakeRenderer;

const api = (path: string, init?: Parameters<typeof http>[2]) => http(server.port, path, init);
const issuePaths = (res: HttpResult) => res.json<{ issues: Array<{ path: unknown[]; message: string }> }>().issues.map((issue) => issue.path);

async function digestTree(root: string, skip: (rel: string) => boolean): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      const rel = relative(root, full);
      if (rel.startsWith('.studio') || skip(rel)) continue;
      if (entry.isDirectory()) await walk(full);
      else out[rel] = createHash('sha256').update(await readFile(full)).digest('hex');
    }
  };
  await walk(root);
  return out;
}

beforeAll(async () => {
  const made = await makeHome();
  home = made.home;
  dir = made.projectDir;
  renderer = new FakeRenderer({ concurrency: 2 });
  server = await boot(home, { core: { renderer } });
  await server.core.idle();
});
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

describe('AC15: workspace (E1)', () => {
  it('GET /api/workspaces: danh sách kèm projectCount', async () => {
    const res = await api('/api/workspaces');
    expect(res.status).toBe(200);
    expect(res.json()).toEqual([expect.objectContaining({ slug: WS, name: 'Starnest', projectCount: 1, createdAt: expect.any(String) })]);
  });

  it('POST /api/workspaces: tạo, sinh slug từ tên tiếng Việt, thấy ngay ở GET và trên đĩa', async () => {
    const res = await api('/api/workspaces', { method: 'POST', body: { name: 'Đội Thiết Kế' } });
    expect(res.status).toBe(201);
    const workspace = res.json<{ slug: string; name: string }>();
    expect(workspace).toMatchObject({ slug: 'doi-thiet-ke', name: 'Đội Thiết Kế' });
    expect((await stat(join(home, 'workspaces', 'doi-thiet-ke', 'workspace.json'))).isFile()).toBe(true);
    const list = (await api('/api/workspaces')).json<Array<{ slug: string; projectCount: number }>>();
    expect(list.find((w) => w.slug === 'doi-thiet-ke')?.projectCount).toBe(0);
  });

  it('POST /api/workspaces: slug tự chọn được dùng', async () => {
    const res = await api('/api/workspaces', { method: 'POST', body: { name: 'Khác', slug: 'tu-chon' } });
    expect(res.status).toBe(201);
    expect(res.json()).toMatchObject({ slug: 'tu-chon' });
  });

  it('POST /api/workspaces: slug trùng trả 409 và không đụng dữ liệu cũ', async () => {
    const before = await readFile(join(home, 'workspaces', WS, 'workspace.json'), 'utf8');
    const res = await api('/api/workspaces', { method: 'POST', body: { name: 'Starnest khác', slug: WS } });
    expect(res.status).toBe(409);
    expect(res.json()).toMatchObject({ code: 'SLUG_CONFLICT' });
    expect(await readFile(join(home, 'workspaces', WS, 'workspace.json'), 'utf8')).toBe(before);
  });

  it('POST /api/workspaces: body sai trả 400 kèm issues[].path', async () => {
    const empty = await api('/api/workspaces', { method: 'POST', body: {} });
    expect(empty.status).toBe(400);
    expect(issuePaths(empty)).toContainEqual(['name']);
    const badSlug = await api('/api/workspaces', { method: 'POST', body: { name: 'A', slug: 'Sai Slug' } });
    expect(badSlug.status).toBe(400);
    expect(issuePaths(badSlug)).toContainEqual(['slug']);
    const extra = await api('/api/workspaces', { method: 'POST', body: { name: 'A', lạ: 1 } });
    expect(extra.status).toBe(400);
    for (const res of [empty, badSlug, extra]) {
      for (const issue of res.json<{ issues: Array<{ path: unknown; message: string }> }>().issues) {
        expect(Array.isArray(issue.path)).toBe(true);
        expect(issue.message).toEqual(expect.any(String));
      }
    }
  });
});

describe('AC15: project (E3)', () => {
  it('GET /api/workspaces/:ws/projects: tóm tắt số màn, góp ý mở, lỗi chặn, cập nhật', async () => {
    const res = await api(`/api/workspaces/${WS}/projects`);
    expect(res.status).toBe(200);
    const [summary] = res.json<Array<Record<string, unknown>>>();
    expect(summary).toMatchObject({
      slug: PROJECT,
      name: 'Học lái ô tô',
      status: 'active',
      themes: ['light', 'dark'],
      coverFrame: 'S03',
      screenCount: 9,
      blockingErrors: 0,
      errors: [],
      updatedAt: expect.any(String),
    });
    expect(summary?.openComments).toEqual(expect.any(Number));
  });

  it('GET /api/workspaces/:ws/projects: workspace lạ 404, slug sai 400', async () => {
    expect((await api('/api/workspaces/khong-co/projects')).status).toBe(404);
    const bad = await api('/api/workspaces/Sai_Slug/projects');
    expect(bad.status).toBe(400);
    expect(issuePaths(bad)).toContainEqual(['ws']);
  });

  it('POST /api/workspaces/:ws/projects: tạo theo khuôn mẫu, có trong danh sách ngay và đủ file trên đĩa', async () => {
    const res = await api(`/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'Ứng dụng Mới', themes: ['light', 'dark'] } });
    expect(res.status).toBe(201);
    expect(res.json()).toMatchObject({ slug: 'ung-dung-moi', name: 'Ứng dụng Mới', workspace: WS, status: 'active', themes: ['light', 'dark'] });
    for (const file of ['project.json', 'system/tokens.css', 'system/base.css', '.gitignore']) {
      expect((await stat(join(home, 'workspaces', WS, 'projects', 'ung-dung-moi', file))).isFile()).toBe(true);
    }
    const list = (await api(`/api/workspaces/${WS}/projects`)).json<Array<{ slug: string }>>();
    expect(list.map((p) => p.slug)).toContain('ung-dung-moi');
  });

  it('POST /api/workspaces/:ws/projects: slug trùng 409, workspace lạ 404', async () => {
    const dup = await api(`/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'Trùng', slug: PROJECT } });
    expect(dup.status).toBe(409);
    expect(dup.json()).toMatchObject({ code: 'SLUG_CONFLICT' });
    expect((await api('/api/workspaces/khong-co/projects', { method: 'POST', body: { name: 'X' } })).status).toBe(404);
  });

  it('POST /api/workspaces/:ws/projects: body sai trả 400 kèm issues[].path', async () => {
    const noName = await api(`/api/workspaces/${WS}/projects`, { method: 'POST', body: { platforms: ['android'] } });
    expect(noName.status).toBe(400);
    expect(issuePaths(noName)).toContainEqual(['name']);
    const badTheme = await api(`/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'X', themes: ['dark', 'light'] } });
    expect(badTheme.status).toBe(400);
    expect(issuePaths(badTheme).some((path) => path[0] === 'themes')).toBe(true);
    const badDevice = await api(`/api/workspaces/${WS}/projects`, { method: 'POST', body: { name: 'X', devices: ['may-la'] } });
    expect(badDevice.status).toBe(400);
    expect(issuePaths(badDevice).some((path) => path[0] === 'devices')).toBe(true);
    const notJson = await api(`/api/workspaces/${WS}/projects`, { method: 'POST', body: '{không phải json' });
    expect(notJson.status).toBe(400);
  });

  it('PATCH /api/projects/:ws/:p: đổi tên và ảnh bìa, cập nhật updatedAt, phản ánh ở GET', async () => {
    const before = (await api(`/api/workspaces/${WS}/projects`)).json<Array<{ slug: string; updatedAt: string }>>().find((p) => p.slug === PROJECT);
    await new Promise((done) => setTimeout(done, 5));
    const res = await api(`/api/projects/${REF}`, { method: 'PATCH', body: { name: 'Học lái xe', coverFrame: 'S05' } });
    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({ slug: PROJECT, name: 'Học lái xe', coverFrame: 'S05' });
    const after = (await api(`/api/workspaces/${WS}/projects`)).json<Array<Record<string, unknown>>>().find((p) => p.slug === PROJECT);
    expect(after).toMatchObject({ name: 'Học lái xe', coverFrame: 'S05' });
    expect(after?.updatedAt).not.toBe(before?.updatedAt);
    expect(JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'))).toMatchObject({ name: 'Học lái xe', coverFrame: 'S05' });
  });

  it('PATCH /api/projects/:ws/:p: coverFrame null bỏ ảnh bìa; coverFrame không có thật trả 404', async () => {
    const missing = await api(`/api/projects/${REF}`, { method: 'PATCH', body: { coverFrame: 'S99' } });
    expect(missing.status).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'FRAME_NOT_FOUND' });
    const cleared = await api(`/api/projects/${REF}`, { method: 'PATCH', body: { coverFrame: null } });
    expect(cleared.status).toBe(200);
    expect(cleared.json()).not.toHaveProperty('coverFrame');
    await api(`/api/projects/${REF}`, { method: 'PATCH', body: { coverFrame: 'S03' } });
  });

  it('PATCH /api/projects/:ws/:p: lưu trữ chỉ đổi status sang archived, không xoá hay sửa file nào khác', async () => {
    const before = await digestTree(dir, (rel) => rel === 'project.json');
    const res = await api(`/api/projects/${REF}`, { method: 'PATCH', body: { status: 'archived' } });
    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({ status: 'archived' });
    // Mọi file (trừ project.json) còn nguyên và không đổi nội dung.
    expect(await digestTree(dir, (rel) => rel === 'project.json')).toEqual(before);
    const onDisk = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8')) as Record<string, unknown>;
    expect(onDisk.status).toBe('archived');
    // Project vẫn còn trong danh sách và vẫn xem được canvas.
    const list = (await api(`/api/workspaces/${WS}/projects`)).json<Array<{ slug: string; status: string; screenCount: number }>>();
    expect(list.find((p) => p.slug === PROJECT)).toMatchObject({ status: 'archived', screenCount: 9 });
    expect((await api(`/api/projects/${REF}/canvas`)).status).toBe(200);
    // Khôi phục.
    const restored = await api(`/api/projects/${REF}`, { method: 'PATCH', body: { status: 'active' } });
    expect(restored.json()).toMatchObject({ status: 'active' });
  });

  it('PATCH /api/projects/:ws/:p: body sai trả 400 kèm issues[].path; project lạ 404', async () => {
    const empty = await api(`/api/projects/${REF}`, { method: 'PATCH', body: {} });
    expect(empty.status).toBe(400);
    expect(empty.json()).toHaveProperty('issues');
    const badStatus = await api(`/api/projects/${REF}`, { method: 'PATCH', body: { status: 'deleted' } });
    expect(badStatus.status).toBe(400);
    expect(issuePaths(badStatus)).toContainEqual(['status']);
    const blankName = await api(`/api/projects/${REF}`, { method: 'PATCH', body: { name: '   ' } });
    expect(blankName.status).toBe(400);
    expect(issuePaths(blankName)).toContainEqual(['name']);
    expect((await api(`/api/projects/${WS}/khong-co`, { method: 'PATCH', body: { name: 'X' } })).status).toBe(404);
  });
});

describe('AC15: canvas, kiểm, ảnh chụp (E5)', () => {
  it('GET /api/projects/:ws/:p/canvas: page, section, frame và vị trí đã tính', async () => {
    const res = await api(`/api/projects/${REF}/canvas`);
    expect(res.status).toBe(200);
    const canvas = res.json<{
      project: string;
      theme: string;
      errors: unknown[];
      pages: Array<{ id: string; sections: unknown[]; frames: Array<{ id: string; x: number; y: number; width: number; height: number; version: string | null; error: unknown }> }>;
    }>();
    expect(canvas).toMatchObject({ project: REF, theme: 'light', errors: [] });
    expect(canvas.pages.map((page) => page.id)).toContain('design');
    const frames = canvas.pages.flatMap((page) => page.frames);
    expect(frames).toHaveLength(FRAME_COUNT);
    expect(frames.map((f) => f.id)).toEqual(expect.arrayContaining(['S01', 'S05@dung', 'S05@sai', 'S07@het-gio']));
    for (const frame of frames) {
      for (const key of ['x', 'y', 'width', 'height'] as const) expect(frame[key]).toEqual(expect.any(Number));
      expect(frame.width).toBeGreaterThan(0);
      expect(frame.version).toMatch(/\S/);
      expect(frame.error).toBeNull();
    }
    expect(canvas.pages.find((page) => page.id === 'design')?.sections.length).toBeGreaterThan(0);
  });

  it('GET /api/projects/:ws/:p/canvas: flows đọc từ flows/flows.json; thiếu, hỏng hoặc sai schema thì mảng rỗng', async () => {
    const flowsOf = async () => (await api(`/api/projects/${REF}/canvas`)).json<{ flows: Array<{ id: string; name: string; start: string }> }>().flows;
    const file = join(dir, 'flows', 'flows.json');
    const original = await readFile(file, 'utf8');
    try {
      expect(await flowsOf()).toEqual([
        expect.objectContaining({ id: 'onboarding', start: 'S01' }),
        expect.objectContaining({ id: 'mock-exam', start: 'S06' }),
      ]);
      await writeFile(file, '{ không phải json');
      expect(await flowsOf()).toEqual([]);
      await writeFile(file, JSON.stringify({ schemaVersion: 1, flows: [{ id: 'x', name: 'X', start: 'không-phải-id-frame' }] }));
      expect(await flowsOf()).toEqual([]);
      await rm(file);
      expect(await flowsOf()).toEqual([]);
    } finally {
      await writeFile(file, original);
    }
  });

  it('GET /api/projects/:ws/:p/canvas: project lạ 404', async () => {
    const res = await api(`/api/projects/${WS}/khong-co/canvas`);
    expect(res.status).toBe(404);
    expect(res.json()).toMatchObject({ code: 'PROJECT_NOT_FOUND' });
  });

  it('GET .../frames/:id/checks: kết quả của phiên bản hiện tại, đúng schema; theme chọn được', async () => {
    const res = await api(`/api/projects/${REF}/frames/S01/checks`);
    expect(res.status).toBe(200);
    const body = res.json<{ frame: string; version: string; theme: string; status: string; checks: { counts: object; findings: unknown[] } }>();
    expect(body).toMatchObject({ frame: 'S01', theme: 'light', status: 'ready', checks: { counts: { block: 0, should: 0, hint: 0 }, findings: [] } });
    const canvasVersion = (await api(`/api/projects/${REF}/canvas`)).json<{ pages: Array<{ frames: Array<{ id: string; version: string }> }> }>().pages.flatMap((p) => p.frames).find((f) => f.id === 'S01')?.version;
    expect(body.version).toBe(canvasVersion);
    const dark = (await api(`/api/projects/${REF}/frames/S01/checks?theme=dark`)).json<{ theme: string; status: string }>();
    expect(dark).toMatchObject({ theme: 'dark', status: 'ready' });
    expect((await api(`/api/projects/${REF}/frames/S05@dung/checks`)).status).toBe(200);
  });

  it('canvas trả tên và mọi theme của project; project chưa từng đọc được project.json vẫn được liệt kê với đường dẫn và lỗi', async () => {
    const canvas = (await api(`/api/projects/${REF}/canvas`)).json<{ name: string; themes: string[] }>();
    expect(canvas).toMatchObject({ name: expect.any(String), themes: ['light', 'dark'] });

    const broken = join(home, 'workspaces', WS, 'projects', 'hong');
    await mkdir(broken, { recursive: true });
    await writeFile(join(broken, 'project.json'), '{ "schemaVersion": 1 }');
    const summary = await waitUntil(async () => {
      const list = (await api(`/api/workspaces/${WS}/projects`)).json<Array<{ slug: string; unreadable: boolean; path: string; errors: Array<{ file: string }> }>>();
      return list.find((item) => item.slug === 'hong');
    });
    expect(summary).toMatchObject({ unreadable: true, path: broken });
    expect(summary.errors.some((error) => error.file === 'project.json')).toBe(true);
    // Project khác không bị ảnh hưởng.
    const list = (await api(`/api/workspaces/${WS}/projects`)).json<Array<{ slug: string; unreadable: boolean }>>();
    expect(list.find((item) => item.slug === PROJECT)?.unreadable).toBe(false);
    await rm(broken, { recursive: true, force: true });
    await waitUntil(async () => !(await api(`/api/workspaces/${WS}/projects`)).json<Array<{ slug: string }>>().some((item) => item.slug === 'hong'));
  });

  it('theme mặc định của canvas và checks cùng là theme đầu của project.themes, kể cả khi client đang xem theme khác', async () => {
    const client = await WsClient.connect(server.port);
    try {
      client.send({ event: 'viewport.visible', data: { project: REF, frames: ['S01'], theme: 'dark' } });
      await server.core.idle();
      const canvasTheme = async (query = '') => (await api(`/api/projects/${REF}/canvas${query}`)).json<{ theme: string }>().theme;
      const checksTheme = async (query = '') => (await api(`/api/projects/${REF}/frames/S01/checks${query}`)).json<{ theme: string }>().theme;
      expect(await canvasTheme()).toBe('light');
      expect(await checksTheme()).toBe('light');
      expect(await canvasTheme('?theme=dark')).toBe('dark');
      expect(await checksTheme('?theme=dark')).toBe('dark');
      expect((await api(`/api/projects/${REF}/canvas?theme=xanh`)).status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('GET .../frames/:id/checks: frame lạ 404, theme không hợp lệ 400', async () => {
    expect((await api(`/api/projects/${REF}/frames/S99/checks`)).status).toBe(404);
    const bad = await api(`/api/projects/${REF}/frames/S01/checks?theme=xanh`);
    expect(bad.status).toBe(400);
    expect(issuePaths(bad)).toContainEqual(['theme']);
  });

  it('GET /snapshots/:ws/:p/:frame/:version/:level: trả PNG đúng theo (phiên bản, theme); thiếu 404; level sai 400', async () => {
    const version = await waitUntil(async () => {
      const body = (await api(`/api/projects/${REF}/frames/S01/checks`)).json<{ version: string; status: string }>();
      return body.status === 'ready' ? body.version : undefined;
    });
    const res = await new Promise<{ status: number; type: string | undefined; magic: string }>((resolveFetch, reject) => {
      fetch(`http://127.0.0.1:${server.port}/snapshots/${REF}/S01/${version}/2x?theme=dark`).then(async (r) => {
        resolveFetch({ status: r.status, type: r.headers.get('content-type') ?? undefined, magic: Buffer.from(await r.arrayBuffer()).subarray(1, 4).toString('latin1') });
      }, reject);
    });
    expect(res).toEqual({ status: 200, type: 'image/png', magic: 'PNG' });
    expect((await api(`/snapshots/${REF}/S01/000000000000/2x`)).status).toBe(404);
    const badLevel = await api(`/snapshots/${REF}/S01/${version}/9x`);
    expect(badLevel.status).toBe(400);
    expect(issuePaths(badLevel)).toContainEqual(['level']);
  });
});
