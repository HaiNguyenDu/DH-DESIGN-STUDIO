import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FrameRenderer, RenderOutput, RenderRequest } from '@studio/renderer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createWorkspace, projectDir, StudioCore } from './index.js';

const SAMPLE = resolve(import.meta.dirname, '../../../fixtures/sample-project');
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

class FakeRenderer implements FrameRenderer {
  readonly concurrency = 2;
  readonly requests: RenderRequest[] = [];
  async start(): Promise<void> {}
  async close(): Promise<void> {}
  async render(request: RenderRequest): Promise<RenderOutput> {
    this.requests.push(request);
    const { frame, version, theme } = request;
    const bytes = new Uint8Array([1, 2, 3]);
    return {
      images: { '2x': bytes, '1x': bytes, '0.25x': bytes },
      checks: { schemaVersion: 1, frame, version, theme, ranAt: new Date().toISOString(), findings: [], counts: { block: 0, should: 0, hint: 0 } },
      nodes: { schemaVersion: 1, frame, version, theme, nodes: {} },
    };
  }
}

describe('AC7: lần quét đầu không ép render lại', () => {
  let home: string;
  let dir: string;
  let core: StudioCore | undefined;
  let renderer: FakeRenderer;
  let snapshots: string[];

  const open = async (): Promise<void> => {
    renderer = new FakeRenderer();
    snapshots = [];
    core = new StudioCore({ home, renderer, debounceMs: 50 });
    core.on((event) => {
      if (event.event === 'frame.snapshot') snapshots.push(`${event.data.id}|${event.data.theme}`);
    });
    await core.start();
    await core.idle();
    await sleep(300);
    await core.idle();
  };
  const close = async (): Promise<void> => {
    await core?.stop();
    core = undefined;
  };
  const append = async (rel: string, text: string): Promise<void> => {
    const file = join(dir, rel);
    await writeFile(file, `${await readFile(file, 'utf8')}${text}`);
  };
  const rendered = () => new Set(renderer.requests.map((request) => request.frame));

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'studio-restart-'));
    await createWorkspace({ home, name: 'Starnest', slug: 'starnest' });
    dir = projectDir(home, 'starnest', 'hoc-lai-o-to');
    await cp(SAMPLE, dir, { recursive: true });
    // Giữ S07 và S01 cho nhanh: test kiểm quyết định render, không kiểm cả project.
    for (const name of await readdir(join(dir, 'screens'))) if (name !== 'S07' && name !== 'S01') await rm(join(dir, 'screens', name), { recursive: true });
    await open();
  }, 30_000);

  afterEach(async () => {
    await close();
    await rm(home, { recursive: true, force: true });
  });

  it('khởi động lại khi không có thay đổi: không render lại và không có frame.snapshot', async () => {
    expect(renderer.requests.length).toBeGreaterThan(0);
    await close();
    await open();
    expect(renderer.requests).toEqual([]);
    expect(snapshots).toEqual([]);
  }, 30_000);

  it('sửa tokens/ lúc server tắt: render lại mọi frame', async () => {
    const before = rendered();
    expect(before.size).toBeGreaterThan(0);
    await close();
    await append('tokens/tokens.json', '\n');
    await open();
    expect(rendered()).toEqual(before);
  }, 30_000);

  it('sửa system/ lúc server tắt: chỉ render lại frame dùng file đó', async () => {
    await close();
    await writeFile(join(dir, 'system/extra.css'), 'body{}');
    await append('system/components.css', '\n/* sửa */');
    await open();
    // Cả hai màn dùng system/components.css qua <link>.
    expect(rendered().size).toBeGreaterThan(0);
    for (const frame of rendered()) expect(frame).toMatch(/^S0[17]/);
  }, 30_000);

  it('sửa tokens/ lúc server đang chạy: vẫn ép render', async () => {
    renderer.requests.length = 0;
    await append('tokens/tokens.json', '\n');
    const deadline = Date.now() + 10_000;
    while (rendered().size < 2 && Date.now() < deadline) await sleep(50);
    await core?.idle();
    expect(rendered().size).toBeGreaterThanOrEqual(2);
  }, 30_000);

  it('sửa system/ lúc server đang chạy: ép render dù phiên bản frame không dùng file đó không đổi', async () => {
    renderer.requests.length = 0;
    await writeFile(join(dir, 'system/unused.css'), 'body{}');
    const deadline = Date.now() + 10_000;
    while (rendered().size < 2 && Date.now() < deadline) await sleep(50);
    await core?.idle();
    expect(rendered().size).toBeGreaterThanOrEqual(2);
  }, 30_000);
});
