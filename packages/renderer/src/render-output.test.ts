import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FrameFactsSchema, FrameNodesSchema } from '@studio/contract';
import { ChromiumPool } from './chromium-pool.js';
import type { RenderOutput } from './types.js';

const SAMPLE = resolve(import.meta.dirname, '../../../fixtures/sample-project');
// android-medium
const WIDTH = 412;
const HEIGHT = 915;

describe('AC3, AC20: ảnh nhiều mức và bản đồ node của một lần render', () => {
  let dir: string;
  let output: RenderOutput;
  const pool = new ChromiumPool({ pages: 1, jobTimeoutMs: 30_000 });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studio-render-output-'));
    await cp(SAMPLE, dir, { recursive: true });
    await pool.start();
    output = await pool.render({
      frame: 'S07',
      version: '0123456789ab',
      theme: 'light',
      projectDir: dir,
      file: join(dir, 'screens/S07/index.html'),
      device: 'android-medium',
      width: WIDTH,
      height: HEIGHT,
    });
  }, 60_000);

  afterAll(async () => {
    await pool.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('đủ ba mức ảnh, đúng định dạng và kích thước', async () => {
    expect(Object.keys(output.images).sort()).toEqual(['0.25x', '1x', '2x']);
    const sizes = await Promise.all(Object.values(output.images).map(async (image) => {
      const { format, width, height } = await sharp(image).metadata();
      return { format, width, height };
    }));
    expect(Object.fromEntries(Object.keys(output.images).map((level, index) => [level, sizes[index]]))).toEqual({
      '2x': { format: 'png', width: WIDTH * 2, height: HEIGHT * 2 },
      '1x': { format: 'webp', width: WIDTH, height: HEIGHT },
      '0.25x': { format: 'webp', width: Math.round(WIDTH / 4), height: Math.round(HEIGHT / 4) },
    });
  });

  it('mức nhỏ giữ nội dung của ảnh gốc, không phải ảnh trống', async () => {
    const { data } = await sharp(output.images['0.25x']).raw().toBuffer({ resolveWithObject: true });
    expect(new Set(data).size).toBeGreaterThan(8);
  });

  it('nodes.json đúng schema và có hộp, chữ của S07.optionA', () => {
    expect(FrameNodesSchema.safeParse(output.nodes).success).toBe(true);
    expect(output.nodes).toMatchObject({ frame: 'S07', version: '0123456789ab', theme: 'light' });
    const option = output.nodes.nodes['S07.optionA'];
    expect(option).toBeDefined();
    expect(option?.rect.width).toBeGreaterThan(0);
    expect(option?.rect.height).toBeGreaterThan(0);
    expect(option!.rect.x + option!.rect.width).toBeLessThanOrEqual(WIDTH);
    expect(option?.text.length).toBeGreaterThan(0);
  });

  it('chữ dài bị cắt còn tối đa 200 ký tự, id trùng hoặc sai dạng bị bỏ', async () => {
    await mkdir(join(dir, 'screens/S01'), { recursive: true });
    await writeFile(
      join(dir, 'screens/S01/long.html'),
      `<!doctype html><html><body>
<p data-node="S01.long">${'😀'.repeat(150)}</p>
<p data-node="S01.dup">đầu</p><p data-node="S01.dup">sau</p><p data-node="not a node">x</p>
</body></html>`,
    );
    const result = await pool.render({
      frame: 'S01',
      version: 'ffffffffffff',
      theme: 'light',
      projectDir: dir,
      file: join(dir, 'screens/S01/long.html'),
      device: 'android-medium',
      width: WIDTH,
      height: HEIGHT,
    });
    expect(Object.keys(result.nodes.nodes).sort()).toEqual(['S01.dup', 'S01.long']);
    expect(result.nodes.nodes['S01.long']?.text).toBe('😀'.repeat(100));
    expect(result.nodes.nodes['S01.dup']?.text).toBe('đầu');
    expect(FrameNodesSchema.safeParse(result.nodes).success).toBe(true);
  }, 60_000);

  it('facts: số đo xuyên màn chỉ có khi request đặt cờ', async () => {
    expect(output.facts).toBeUndefined();
    const result = await pool.render({
      frame: 'S07',
      version: '0123456789ab',
      theme: 'light',
      projectDir: dir,
      file: join(dir, 'screens/S07/index.html'),
      device: 'android-medium',
      width: WIDTH,
      height: HEIGHT,
      facts: true,
    });
    expect(FrameFactsSchema.parse(result.facts)).toMatchObject({ frame: 'S07', version: '0123456789ab', theme: 'light' });
    expect(result.facts?.fixtures).toContainEqual({ key: 'exam.timeLeft', text: '14:32', node: 'S07.timer' });
    expect(result.facts?.navs).toEqual(expect.arrayContaining(['S06', 'S08']));
    expect(result.facts?.roles.find((role) => role.node === 'S07.next')).toMatchObject({ role: 'Button/Primary', height: 56 });
  }, 60_000);
});

describe('cờ của request: png1x và colorOnly', () => {
  let dir: string;
  const pool = new ChromiumPool({ pages: 1, jobTimeoutMs: 30_000 });
  const request = (extra: { theme?: 'light' | 'dark'; colorOnly?: boolean; png1x?: boolean } = {}) => ({
    frame: 'S01',
    version: 'ffffffffffff',
    theme: extra.theme ?? 'light',
    projectDir: dir,
    file: join(dir, 'screens/S01/emoji.html'),
    device: 'android-medium',
    width: WIDTH,
    height: HEIGHT,
    ...extra,
  });
  const rules = (output: RenderOutput) => output.checks.findings.map((finding) => finding.rule);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studio-render-flags-'));
    await cp(SAMPLE, dir, { recursive: true });
    await writeFile(join(dir, 'screens/S01/emoji.html'), '<!doctype html><html><body><p data-node="S01.title">Xin chào 😀</p></body></html>');
    await pool.start();
  }, 60_000);

  afterAll(async () => {
    await pool.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('png1x: ảnh PNG đúng cỡ frame; không đặt cờ thì không có', async () => {
    const output = await pool.render(request({ png1x: true }));
    const png = output.png1x;
    expect(png).toBeDefined();
    const meta = await sharp(png).metadata();
    expect({ format: meta.format, width: meta.width, height: meta.height }).toEqual({ format: 'png', width: WIDTH, height: HEIGHT });
    expect((await pool.render(request())).png1x).toBeUndefined();
  }, 60_000);

  it('colorOnly: chỉ luật phụ thuộc màu chạy; bỏ trống thì theme đầu chạy đủ, theme sau chỉ luật màu', async () => {
    expect(rules(await pool.render(request()))).toContain('C-COPY-02');
    expect(rules(await pool.render(request({ colorOnly: true })))).not.toContain('C-COPY-02');
    expect(rules(await pool.render(request({ theme: 'dark' })))).not.toContain('C-COPY-02');
    expect(rules(await pool.render(request({ theme: 'dark', colorOnly: false })))).toContain('C-COPY-02');
  }, 60_000);
});
