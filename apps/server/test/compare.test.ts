import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CompareResponse } from '@studio/contract';
import { DIFF_FILL } from '@studio/core';
import { REF, WS, FakeRenderer, boot, cleanup, http, makeHome, stopAll } from './harness.js';
import type { RunningServer } from '../src/main.js';

let home: string;
let dir: string;
let server: RunningServer;

const api = (path: string) => http(server.port, path);

// Phiên bản giả, không trùng phiên bản thật của frame nên pipeline chụp không ghi đè.
const V1 = 'aaaaaaaaaaa1';
const V2 = 'aaaaaaaaaaa2';
const MISSING = 'aaaaaaaaaaa3';

/** Ảnh trắng 100×100; `dots` điểm đầu của lưới 10×10 tô đen. */
function png(dots: number): Buffer {
  const image = new PNG({ width: 100, height: 100 });
  image.data.fill(255);
  for (let i = 0; i < dots; i += 1) image.data.set([0, 0, 0, 255], (((Math.floor(i / 10) * 10 + 5) * 100) + (i % 10) * 10 + 5) * 4);
  return PNG.sync.write(image);
}

async function put(rel: string, data: Buffer): Promise<void> {
  await mkdir(dirname(join(dir, rel)), { recursive: true });
  await writeFile(join(dir, rel), data);
}

beforeAll(async () => {
  ({ home, projectDir: dir } = await makeHome());
  server = await boot(home, { core: { renderer: new FakeRenderer({ concurrency: 2 }), debounceMs: 40 } });
  await server.core.idle();
  // V1 có ở cả ảnh chốt của vòng lẫn `.studio`: ảnh của vòng thắng. V2 chỉ có trong `.studio`.
  await put(`reviews/round-01/snapshots/S03/${V1}/light@2x.png`, png(0));
  await put(`.studio/snapshots/S03/${V1}/light@2x.png`, png(50));
  await put(`.studio/snapshots/S03/${V2}/light@2x.png`, png(100));
}, 30_000);
afterAll(async () => {
  await stopAll();
  await cleanup(home);
});

describe('AC19: GET /api/projects/:ws/:p/compare', () => {
  it('200: ảnh của vòng trước, rồi tới .studio; 100 điểm khác trên 10 000 là 1%; ảnh diff tải được', async () => {
    const res = await api(`/api/projects/${REF}/compare?frame=S03&a=${V1}&b=${V2}`);
    expect(res.status).toBe(200);
    const body = res.json<CompareResponse>();
    expect(body).toMatchObject({ project: REF, frame: 'S03', a: V1, b: V2, theme: 'light', width: 100, height: 100, changedPixels: 100, totalPixels: 10_000, percent: 1 });
    expect(body.diffUrl).toBe(`/api/projects/${REF}/compare/diff?frame=S03&a=${V1}&b=${V2}&theme=light`);

    const image = await fetch(`http://127.0.0.1:${server.port}${body.diffUrl}`);
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/png');
    const diff = PNG.sync.read(Buffer.from(await image.arrayBuffer()));
    expect([diff.width, diff.height]).toEqual([100, 100]);
    expect([...diff.data.subarray((5 * 100 + 5) * 4, (5 * 100 + 5) * 4 + 4)]).toEqual([1, 3, 5, 7].map((at) => Number.parseInt(DIFF_FILL.light.slice(at, at + 2), 16)));
  });

  it('route ảnh diff tự so khi chưa có cache; scheme=dark tô màu tối', async () => {
    const image = await fetch(`http://127.0.0.1:${server.port}/api/projects/${REF}/compare/diff?frame=S03&a=${V2}&b=${V1}&scheme=dark`);
    expect(image.status).toBe(200);
    const diff = PNG.sync.read(Buffer.from(await image.arrayBuffer()));
    expect([...diff.data.subarray((5 * 100 + 5) * 4, (5 * 100 + 5) * 4 + 4)]).toEqual([1, 3, 5, 7].map((at) => Number.parseInt(DIFF_FILL.dark.slice(at, at + 2), 16)));
  });

  it('400: theme sai, thiếu tham số hoặc phiên bản sai định dạng', async () => {
    const badTheme = await api(`/api/projects/${REF}/compare?frame=S03&a=${V1}&b=${V2}&theme=sepia`);
    expect(badTheme.status).toBe(400);
    expect(badTheme.json()).toMatchObject({ code: 'VALIDATION_FAILED', issues: [{ path: ['theme'] }] });
    expect((await api(`/api/projects/${REF}/compare?frame=S03&a=${V1}`)).status).toBe(400);
    expect((await api(`/api/projects/${REF}/compare?frame=S03&a=v1&b=${V2}`)).status).toBe(400);
  });

  it('404 SNAPSHOT_NOT_FOUND khi không có ảnh ở cả vòng lẫn .studio, kể cả ở route ảnh; project không có thì 404', async () => {
    const res = await api(`/api/projects/${REF}/compare?frame=S03&a=${V1}&b=${MISSING}`);
    expect(res.status).toBe(404);
    expect(res.json()).toMatchObject({ code: 'SNAPSHOT_NOT_FOUND' });
    // V1 chỉ có ở theme sáng.
    expect((await api(`/api/projects/${REF}/compare?frame=S03&a=${V1}&b=${V2}&theme=dark`)).json()).toMatchObject({ code: 'SNAPSHOT_NOT_FOUND' });
    expect((await api(`/api/projects/${REF}/compare/diff?frame=S03&a=${MISSING}&b=${V2}`)).status).toBe(404);
    expect((await api(`/api/projects/${WS}/khong-co/compare?frame=S03&a=${V1}&b=${V2}`)).json()).toMatchObject({ code: 'PROJECT_NOT_FOUND' });
  });
});

describe('GET /api/projects/:ws/:p/compare/image', () => {
  it('200: ảnh 2x của một phiên bản, cùng thứ tự nguồn với compare; 404 khi không có ảnh', async () => {
    const read = async (path: string) => {
      const res = await fetch(`http://127.0.0.1:${server.port}${path}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      return PNG.sync.read(Buffer.from(await res.arrayBuffer()));
    };
    const pixel = (image: PNG) => [...image.data.subarray((5 * 100 + 5) * 4, (5 * 100 + 5) * 4 + 4)];
    // V1: ảnh chốt của vòng (trắng) thắng ảnh trong `.studio` (có chấm đen). V2 chỉ có trong `.studio`.
    expect(pixel(await read(`/api/projects/${REF}/compare/image?frame=S03&version=${V1}`))).toEqual([255, 255, 255, 255]);
    expect(pixel(await read(`/api/projects/${REF}/compare/image?frame=S03&version=${V2}&theme=light`))).toEqual([0, 0, 0, 255]);
    expect((await api(`/api/projects/${REF}/compare/image?frame=S03&version=${MISSING}`)).json()).toMatchObject({ code: 'SNAPSHOT_NOT_FOUND' });
    expect((await api(`/api/projects/${REF}/compare/image?frame=S03&version=${V1}&theme=dark`)).status).toBe(404);
  });
});
