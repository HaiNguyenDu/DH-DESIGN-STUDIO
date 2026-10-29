import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProjectTokens, buildTokens, readTokenBundle } from './index.js';

const sampleProject = resolve(import.meta.dirname, '../../../fixtures/sample-project');

const srgb = (components: [number, number, number], hex: string, alpha?: number) => ({ colorSpace: 'srgb', components, hex, ...(alpha === undefined ? {} : { alpha }) });
const color = (value: unknown) => ({ $type: 'color', $value: value });
const ext = (extra: object = {}) => ({ 'studio.contract': { schemaVersion: 1 }, ...extra });

/** Bundle hai theme tối thiểu. `base` và `themeFiles` do từng test chọn. */
const bundleOf = (base: object, light: object, dark: object, pairs: object[] = []) => ({
  themes: ['light', 'dark'],
  resolver: {
    version: '2025.10',
    sets: { base: { sources: [{ $ref: 'tokens.json' }] } },
    modifiers: { theme: { default: 'light', contexts: { light: [{ $ref: 'themes/light.tokens.json' }], dark: [{ $ref: 'themes/dark.tokens.json' }] } } },
    resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
    $extensions: ext(),
  },
  base: { $extensions: ext({ 'studio.pairs': pairs }), ...base },
  themeFiles: { light: { $extensions: ext(), ...light }, dark: { $extensions: ext(), ...dark } },
});

const WHITE = srgb([1, 1, 1], '#FFFFFF');
const BLACK = srgb([0, 0, 0], '#000000');
const RED = srgb([1, 0, 0], '#FF0000');

/** Đọc các khối của tokens.css: `:root` và `:root[data-theme="x"]` thành map tên biến → giá trị. */
function parseCss(css: string) {
  const blocks: Record<string, Record<string, string>> = {};
  for (const match of css.matchAll(/^(:root(?:\[data-theme="(?:light|dark)"\])?) \{\n([\s\S]*?)\n\}/gm)) {
    blocks[match[1] as string] = Object.fromEntries([...(match[2] as string).matchAll(/^ {2}(--[\w-]+): (.*);$/gm)].map((m) => [m[1], m[2]]));
  }
  return blocks;
}

describe('AC7: builder token của sample-project', () => {
  it('snapshot tokens.css', async () => {
    const { css } = await buildProjectTokens(sampleProject);
    expect(css).toMatchSnapshot();
  });

  it('snapshot tokens.contrast.json', async () => {
    const { contrastJson } = await buildProjectTokens(sampleProject);
    expect(contrastJson).toMatchSnapshot();
  });

  it('system/tokens.css và tokens.contrast.json trong fixture khớp builder (không lệch)', async () => {
    const built = await buildProjectTokens(sampleProject);
    expect(await readFile(resolve(sampleProject, 'system/tokens.css'), 'utf8')).toBe(built.css);
    expect(JSON.parse(await readFile(resolve(sampleProject, 'system/tokens.contrast.json'), 'utf8'))).toEqual(built.contrast);
  });

  it('biến giống nhau nằm ở :root, biến khác nhau nằm ở từng :root[data-theme]', async () => {
    const blocks = parseCss((await buildProjectTokens(sampleProject)).css);
    const root = blocks[':root'] ?? {};
    const light = blocks[':root[data-theme="light"]'] ?? {};
    const dark = blocks[':root[data-theme="dark"]'] ?? {};
    expect(Object.keys(root).length).toBeGreaterThan(0);
    expect(Object.keys(light).length).toBeGreaterThan(0);
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
    for (const name of Object.keys(light)) {
      expect(root, `${name} không được vừa ở :root vừa ở theme`).not.toHaveProperty(name);
      expect(light[name], `${name} giống nhau ở hai theme thì phải ở :root`).not.toBe(dark[name]);
    }
    expect(light).toHaveProperty('--color-text-primary');
    expect(root).toHaveProperty('--space-8', '8px');
  });

  it('giá trị đã resolve: không có var() và mọi tên biến dạng --a-b-c', async () => {
    const { css } = await buildProjectTokens(sampleProject);
    expect(css).not.toContain('var(');
    for (const block of Object.values(parseCss(css))) {
      for (const name of Object.keys(block)) expect(name).toMatch(/^--[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it('theme dark của sample-project không lấy giá trị light qua alias', async () => {
    const { css } = await buildProjectTokens(sampleProject);
    const blocks = parseCss(css);
    const light = blocks[':root[data-theme="light"]'] ?? {};
    const dark = blocks[':root[data-theme="dark"]'] ?? {};
    expect(light['--color-text-primary']).toBe('#1F1D1A');
    expect(dark['--color-text-primary']).toBe('#F6F4F0');
    expect(dark['--color-bg-canvas']).toBe('#141311');
  });
});

describe('AC7: dark không lấy nhầm giá trị light qua alias', () => {
  it('alias ở base trỏ tới token mà mỗi theme đặt khác nhau thì resolve theo từng theme', () => {
    const bundle = bundleOf(
      { color: { white: color(WHITE), black: color(BLACK), link: color('{color.bg.canvas}') } },
      { color: { bg: { canvas: color('{color.white}') } } },
      { color: { bg: { canvas: color('{color.black}') } } },
    );
    const blocks = parseCss(buildTokens(bundle).css);
    expect(blocks[':root[data-theme="light"]']?.['--color-link']).toBe('#FFFFFF');
    expect(blocks[':root[data-theme="dark"]']?.['--color-link']).toBe('#000000');
  });

  it('alias nối nhiều bậc vẫn theo theme đang build', () => {
    const bundle = bundleOf(
      { color: { white: color(WHITE), black: color(BLACK), a: color('{color.b}'), b: color('{color.fg}') } },
      { color: { fg: color('{color.black}') } },
      { color: { fg: color('{color.white}') } },
    );
    const blocks = parseCss(buildTokens(bundle).css);
    expect(blocks[':root[data-theme="light"]']?.['--color-a']).toBe('#000000');
    expect(blocks[':root[data-theme="dark"]']?.['--color-a']).toBe('#FFFFFF');
  });

  it('contrast của dark dùng giá trị dark', () => {
    const pairs = [{ fg: '{color.fg}', bg: '{color.bg.canvas}', kind: 'text' }];
    const bundle = bundleOf(
      { color: { white: color(WHITE), black: color(BLACK), fg: color('{color.text}') } },
      { color: { text: color('{color.black}'), bg: { canvas: color('{color.white}') } } },
      { color: { text: color('{color.white}'), bg: { canvas: color('{color.black}') } } },
      pairs,
    );
    const { contrast } = buildTokens(bundle);
    expect(contrast.themes.light?.[0]).toMatchObject({ fgHex: '#000000', bgHex: '#FFFFFF' });
    expect(contrast.themes.dark?.[0]).toMatchObject({ fgHex: '#FFFFFF', bgHex: '#000000' });
  });
});

describe('AC7: tokens.contrast.json theo WCAG 2.2', () => {
  const pairs = [
    { fg: '{color.fg}', bg: '{color.bg.canvas}', kind: 'text' },
    { fg: '{color.fg}', bg: '{color.bg.canvas}', kind: 'large-text' },
  ];
  const withFg = (fg: unknown, canvas: unknown = WHITE) =>
    buildTokens(
      bundleOf(
        {},
        { color: { fg: color(fg), bg: { canvas: color(canvas) } } },
        { color: { fg: color(fg), bg: { canvas: color(canvas) } } },
        pairs,
      ),
    ).contrast;

  it('đen trên trắng: tỉ lệ 21, ngưỡng 4.5 cho text và 3 cho large-text, đạt', () => {
    const [text, large] = withFg(BLACK).themes.light ?? [];
    expect(text).toMatchObject({ ratio: 21, threshold: 4.5, pass: true });
    expect(large).toMatchObject({ ratio: 21, threshold: 3, pass: true });
  });

  it('xám #777777 trên trắng: khoảng 4.48, không đạt ngưỡng text nhưng đạt large-text', () => {
    const [text, large] = withFg(srgb([0x77 / 255, 0x77 / 255, 0x77 / 255], '#777777')).themes.light ?? [];
    expect(text?.ratio).toBeCloseTo(4.48, 2);
    expect(text?.pass).toBe(false);
    expect(large?.pass).toBe(true);
  });

  it('chữ có alpha được trộn source-over lên nền trước khi tính', () => {
    const [entry] = withFg(srgb([0, 0, 0], '#000000', 0.2)).themes.light ?? [];
    expect(entry?.compositedFg).toBe('#CCCCCC');
    expect(entry?.compositedBg).toBe('#FFFFFF');
    expect(entry?.ratio).toBeCloseTo(1.6, 1);
    expect(entry?.ratio).toBeLessThan(21);
  });

  it('nền có alpha được trộn lên canvas', () => {
    const contrast = buildTokens(
      bundleOf(
        {},
        { color: { fg: color(BLACK), bg: { canvas: color(WHITE) }, tint: color(srgb([1, 0, 0], '#FF0000', 0.5)) } },
        { color: { fg: color(BLACK), bg: { canvas: color(WHITE) }, tint: color(srgb([1, 0, 0], '#FF0000', 0.5)) } },
        [{ fg: '{color.fg}', bg: '{color.tint}', kind: 'text' }],
      ),
    ).contrast;
    expect(contrast.themes.light?.[0]?.compositedBg).toMatch(/^#FF(7F|80)(7F|80)$/);
  });

  it('tính riêng từng theme', () => {
    const contrast = buildTokens(
      bundleOf(
        { color: { white: color(WHITE), black: color(BLACK), red: color(RED) } },
        { color: { fg: color('{color.black}'), bg: { canvas: color('{color.white}') } } },
        { color: { fg: color('{color.black}'), bg: { canvas: color('{color.black}') } } },
        pairs.slice(0, 1),
      ),
    ).contrast;
    expect(contrast.themes.light?.[0]).toMatchObject({ ratio: 21, pass: true });
    expect(contrast.themes.dark?.[0]).toMatchObject({ ratio: 1, pass: false });
  });
});

describe('AC7: bundle sai bị từ chối với path zod', () => {
  it('hex không khớp components', () => {
    const bundle = bundleOf({ color: { white: color(srgb([1, 1, 1], '#FFFFFE')) } }, {}, {});
    expect(() => buildTokens(bundle)).toThrowError(/hex/);
  });

  it('đọc được bundle từ thư mục project', async () => {
    const bundle = (await readTokenBundle(sampleProject)) as { themes: string[] };
    expect(bundle.themes).toEqual(['light', 'dark']);
  });
});
