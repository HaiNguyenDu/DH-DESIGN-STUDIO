import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmod, cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createWorkspace, projectDir, writeServerInfo } from '@studio/core';
import { cleanup, studio, type Result } from '../test/helpers.js';
import { charsetFor } from './charsets.js';
import type { DoctorItem, DoctorOptions } from './doctor.js';

/** Project nền của bộ kiểm: có Inter (latin + vietnamese) và Material Symbols đóng gói đủ, contentLanguage vi. */
const BASE = resolve(import.meta.dirname, '../../checks/fixtures/_base');
const PROJECT_REF = 'starnest/mau-kiem';

let home: string;
let dir: string;
const servers: Server[] = [];

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'studio-doctor-')));
  await createWorkspace({ home, name: 'Starnest', slug: 'starnest' });
  dir = projectDir(home, 'starnest', 'mau-kiem');
  await cp(BASE, dir, { recursive: true });
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  await chmod(home, 0o755);
  await cleanup(home);
});

/** Mở một cổng ngẫu nhiên trên 127.0.0.1, giả một tiến trình khác đang chiếm cổng. */
const occupy = () =>
  new Promise<number>((done) => {
    const server = createServer();
    servers.push(server);
    server.listen(0, '127.0.0.1', () => done((server.address() as { port: number }).port));
  });

/** Một cổng đang trống (mở rồi đóng ngay). */
const freePort = async () => {
  const port = await occupy();
  await new Promise((done) => servers.pop()?.close(done));
  return port;
};

const doctor = async (doctorOptions: DoctorOptions = {}, argv: string[] = ['doctor', '--json']): Promise<Result> =>
  studio(home, argv, undefined, { doctor: { ports: [await freePort(), await freePort()], ...doctorOptions } });
const itemsOf = (result: Result): DoctorItem[] => (result.code === 0 ? result.out : result.err.error).checks;
const byId = (result: Result, id: string) => {
  const item = itemsOf(result).find((candidate) => candidate.id === id);
  expect(item, `${id} trong ${itemsOf(result).map((candidate) => candidate.id)}`).toBeDefined();
  return item as DoctorItem;
};
const failedIds = (result: Result) => itemsOf(result).filter((item) => !item.ok).map((item) => item.id);

describe('AC29: studio doctor, server tắt', () => {
  it('mọi mục ok: mã 0, JSON ở stdout, mỗi mục có {id, ok, detail}, đủ các mục theo AC', async () => {
    const result = await doctor();
    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.out.ok).toBe(true);
    const items: DoctorItem[] = result.out.checks;
    expect(items.map((item) => item.id)).toEqual(['node', 'studio-home', 'chromium', expect.stringMatching(/^port-\d+$/), expect.stringMatching(/^port-\d+$/), `fonts:${PROJECT_REF}`]);
    for (const item of items) {
      expect(item.ok, item.detail).toBe(true);
      expect(item.detail).not.toBe('');
      expect(item.fix).toBeUndefined();
    }
    expect(byId(result, `fonts:${PROJECT_REF}`).detail).toContain(`${charsetFor('vi').chars.length} ký tự`);
  }, 60_000);

  it('mã 1: tuỳ chọn lạ hoặc đối số thừa', async () => {
    for (const argv of [['doctor', '--sai'], ['doctor', 'thua']]) {
      const result = await studio(home, argv);
      expect(result.code, argv.join(' ')).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.err.error.code).toBe('USAGE');
    }
  });

  it('thiếu quyền ghi STUDIO_HOME: mã 4, đúng mục studio-home lỗi, kèm fix', async (context) => {
    if (process.getuid?.() === 0) return context.skip();
    await chmod(home, 0o555);
    const result = await doctor();
    expect(result.code).toBe(4);
    expect(result.stdout).toBe('');
    expect(result.err.error.code).toBe('DOCTOR_FAILED');
    expect(failedIds(result)).toEqual(['studio-home']);
    expect(byId(result, 'studio-home')).toMatchObject({ ok: false, detail: expect.stringContaining(home), fix: expect.stringContaining('STUDIO_HOME') });
    expect(byId(result, 'chromium').ok).toBe(true);
  }, 60_000);

  it('STUDIO_HOME chưa có: ok nếu thư mục cha ghi được; cha là file thì lỗi', async () => {
    const missing = join(home, 'chua', 'co');
    const ok = await studio(missing, ['doctor'], undefined, { doctor: { ports: [await freePort(), await freePort()] } });
    expect(byId(ok, 'studio-home')).toMatchObject({ ok: true, detail: expect.stringContaining('chưa có') });

    await writeFile(join(home, 'la-file'), '');
    const bad = await studio(join(home, 'la-file', 'home'), ['doctor'], undefined, { doctor: { ports: [await freePort(), await freePort()] } });
    expect(bad.code).toBe(4);
    expect(byId(bad, 'studio-home').ok).toBe(false);
  }, 60_000);

  it('cổng bị tiến trình khác chiếm: mã 4, đúng mục port-<cổng> lỗi, cổng còn lại ok', async () => {
    const busy = await occupy();
    const free = await freePort();
    const result = await studio(home, ['doctor'], undefined, { doctor: { ports: [busy, free] } });
    expect(result.code).toBe(4);
    expect(failedIds(result)).toEqual([`port-${busy}`]);
    expect(byId(result, `port-${busy}`)).toMatchObject({ ok: false, detail: expect.stringContaining('tiến trình khác'), fix: expect.stringContaining(String(busy)) });
    expect(byId(result, `port-${free}`)).toMatchObject({ ok: true });

    const second = await studio(home, ['doctor'], undefined, { doctor: { ports: [free, busy] } });
    expect(failedIds(second)).toEqual([`port-${busy}`]);
  }, 60_000);

  it('cổng đang do Studio dùng (server.json có pid còn sống giữ đúng cổng đó) thì ok', async () => {
    const app = await occupy();
    const frame = await occupy();
    await writeServerInfo(home, { pid: process.pid, port: app, framePort: frame, startedAt: new Date().toISOString() });
    const result = await studio(home, ['doctor'], undefined, { doctor: { ports: [app, frame] } });
    expect(result.code, result.stderr).toBe(0);
    expect(byId(result, `port-${app}`).detail).toContain(`pid ${process.pid}`);
    expect(byId(result, `port-${frame}`).ok).toBe(true);
  }, 60_000);

  it('server.json của tiến trình đã chết, hay ghi cổng khác, không làm cổng bị chiếm thành ok', async () => {
    const busy = await occupy();
    const free = await freePort();
    await writeServerInfo(home, { pid: 2 ** 22 + 12345, port: busy, framePort: free, startedAt: new Date().toISOString() });
    expect(failedIds(await doctor({ ports: [busy, free] }))).toEqual([`port-${busy}`]);

    await writeServerInfo(home, { pid: process.pid, port: free, framePort: free, startedAt: new Date().toISOString() });
    expect(failedIds(await doctor({ ports: [busy, free] }))).toEqual([`port-${busy}`]);
  }, 60_000);

  it('Node cũ hơn 22: mục node lỗi', async () => {
    const old = await doctor({ nodeVersion: '20.11.1' });
    expect(old.code).toBe(4);
    expect(failedIds(old)).toEqual(['node']);
    expect(byId(old, 'node')).toMatchObject({ detail: expect.stringContaining('20.11.1'), fix: expect.any(String) });
    expect(failedIds(await doctor({ nodeVersion: '22.0.0' }))).toEqual([]);
  }, 60_000);

  it('Chromium không mở được: mục chromium lỗi; font từng project báo chưa kiểm được', async () => {
    const result = await doctor({ chromiumExecutable: join(home, 'khong-co-chromium') });
    expect(result.code).toBe(4);
    expect(failedIds(result)).toEqual(['chromium', `fonts:${PROJECT_REF}`]);
    expect(byId(result, 'chromium').fix).toContain('playwright install chromium');
  }, 60_000);

  it('font thiếu subset tiếng Việt: mục fonts:<project> lỗi, liệt kê ký tự rơi về font dự phòng', async () => {
    const css = join(dir, 'system', 'fonts.css');
    const lines = (await readFile(css, 'utf8')).split('\n');
    await writeFile(css, lines.filter((line) => !line.includes('inter-vietnamese')).join('\n'));
    const result = await doctor();
    expect(result.code).toBe(4);
    expect(failedIds(result)).toEqual([`fonts:${PROJECT_REF}`]);
    const item = byId(result, `fonts:${PROJECT_REF}`);
    expect(item.detail).toMatch(/thiếu \d+\/\d+ ký tự/);
    expect(item.detail).toContain('Inter');
    expect(item.detail).toContain('đ');
    expect(item.fix).toContain('system/fonts/');
  }, 60_000);

  it('vi gồm dấu chồng: subset thiếu các ký tự U+1EA0–1EF9 (ầ, ặ, ở, ữ…) vẫn bị bắt, ký tự khác không bị nhầm', async () => {
    const css = join(dir, 'system', 'fonts.css');
    await writeFile(css, (await readFile(css, 'utf8')).replace('U+1EA0-1EF9, ', ''));
    const result = await doctor();
    expect(failedIds(result)).toEqual([`fonts:${PROJECT_REF}`]);
    const { detail } = byId(result, `fonts:${PROJECT_REF}`);
    for (const char of ['ầ', 'ặ', 'ẫ']) expect(detail).toContain(char);
    expect(detail).not.toContain('đ');
    expect(detail).not.toContain('ă');
  }, 60_000);

  it('project chưa có font nào (như project mới tạo): lỗi, mọi ký tự rơi về font hệ thống', async () => {
    await rm(join(dir, 'system', 'fonts.css'));
    const result = await doctor();
    expect(failedIds(result)).toEqual([`fonts:${PROJECT_REF}`]);
  }, 60_000);

  it('project.json hỏng: mục fonts:<project> lỗi, các mục khác vẫn chạy', async () => {
    await writeFile(join(dir, 'project.json'), '{"schemaVersion":1}');
    const result = await doctor();
    expect(failedIds(result)).toEqual([`fonts:${PROJECT_REF}`]);
    expect(byId(result, `fonts:${PROJECT_REF}`).detail).toContain('project.json');
  }, 60_000);

  it('không có project nào: chỉ các mục môi trường, mã 0', async () => {
    await rm(dir, { recursive: true });
    const result = await doctor();
    expect(result.code, result.stderr).toBe(0);
    expect(result.out.checks.map((item: DoctorItem) => item.id)).not.toContain(`fonts:${PROJECT_REF}`);
  }, 60_000);
});

describe('bộ ký tự theo contentLanguage', () => {
  it('vi có đủ dấu chồng và đ/Đ; ngôn ngữ khác lấy Latin cơ bản', () => {
    const vi = charsetFor('vi').chars;
    for (const char of ['ầ', 'ẫ', 'ặ', 'ở', 'ữ', 'Ầ', 'Ữ', 'đ', 'Đ', 'a', 'Z', '7']) expect(vi).toContain(char);
    expect(new Set(vi).size).toBe(vi.length);
    expect(vi.every((char) => [...char].length === 1)).toBe(true);
    expect(charsetFor('vi-VN').chars).toEqual(vi);
    expect(charsetFor('en-US').chars).not.toContain('ầ');
  });
});
