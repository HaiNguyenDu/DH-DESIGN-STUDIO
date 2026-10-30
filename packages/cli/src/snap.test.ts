import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { RenderError } from '@studio/renderer';
import { REF, WS, FakeRenderer, cleanup, makeHome, studio } from '../test/helpers.js';
import { pngSize } from './png.js';

let home: string;
let dir: string;
beforeEach(async () => {
  ({ home, projectDir: dir } = await makeHome());
});
afterEach(() => cleanup(home));

const longestString = (value: unknown): number => {
  if (typeof value === 'string') return value.length;
  if (Array.isArray(value)) return Math.max(0, ...value.map(longestString));
  if (value && typeof value === 'object') return Math.max(0, ...Object.values(value).map(longestString));
  return 0;
};

describe('AC24: studio snap với Chromium thật (server tắt)', () => {
  it('android-medium: PNG 1x là 412×915 và 2x là 824×1830, mỗi theme một cặp; JSON không có base64', async () => {
    const out = join(dir, 'ra');
    const result = await studio(home, ['snap', REF, '--frame', 'S07', '--out', out, '--json']);
    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(Object.keys(result.out).sort()).toEqual(['frame', 'images', 'version']);
    expect(result.out.frame).toBe('S07');
    expect(result.out.version).toMatch(/^[0-9a-f]{12}$/);
    expect(longestString(result.out)).toBeLessThanOrEqual(1000);

    expect(result.out.images.map((image: { theme: string; scale: number }) => [image.theme, image.scale])).toEqual([['light', 1], ['light', 2], ['dark', 1], ['dark', 2]]);
    for (const image of result.out.images) {
      expect(Object.keys(image).sort()).toEqual(['height', 'path', 'scale', 'theme', 'width']);
      expect(image.path.startsWith(out)).toBe(true);
      const size = image.scale === 1 ? { width: 412, height: 915 } : { width: 824, height: 1830 };
      expect({ width: image.width, height: image.height }).toEqual(size);
      expect(pngSize(await readFile(image.path))).toEqual(size);
    }
    expect((await readdir(out)).sort()).toEqual(['S07.dark.1x.png', 'S07.dark.2x.png', 'S07.light.1x.png', 'S07.light.2x.png']);
  }, 60_000);

  it('--theme dark chỉ ghi ảnh của theme đó; không có --out thì ghi vào .studio/snap/<frame> của project', async () => {
    const result = await studio(home, ['snap', REF, '--frame', 'S07', '--theme', 'dark', '--json']);
    expect(result.code, result.stderr).toBe(0);
    const folder = join(dir, '.studio', 'snap', 'S07');
    expect(result.out.images.map((image: { path: string }) => image.path)).toEqual([join(folder, 'S07.dark.1x.png'), join(folder, 'S07.dark.2x.png')]);
    expect((await stat(join(folder, 'S07.dark.2x.png'))).size).toBeGreaterThan(0);
  }, 60_000);
});

describe('AC21: studio snap, mã thoát (renderer giả)', () => {
  let fake: FakeRenderer;
  beforeEach(() => {
    fake = new FakeRenderer();
  });
  const snap = (...argv: string[]) => studio(home, ['snap', ...argv], () => fake);

  it('đặt png1x cho renderer và ghi ảnh renderer trả về', async () => {
    const out = join(dir, 'ra');
    const result = await snap(REF, '--frame', 'S07@het-gio', '--theme', 'light', '--out', out, '--json');
    expect(result.code).toBe(0);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({ frame: 'S07@het-gio', theme: 'light', device: 'android-medium', width: 412, height: 915, png1x: true });
    expect(result.out.images).toEqual([
      { theme: 'light', scale: 1, width: 1, height: 1, path: join(out, 'S07@het-gio.light.1x.png') },
      { theme: 'light', scale: 2, width: 1, height: 1, path: join(out, 'S07@het-gio.light.2x.png') },
    ]);
  });

  it('mã 3: frame không có; project hoặc workspace không có', async () => {
    const frame = await snap(REF, '--frame', 'S99');
    expect(frame.code).toBe(3);
    expect(frame.err.error.code).toBe('FRAME_NOT_FOUND');
    expect((await snap(`${WS}/khong-co`, '--frame', 'S07')).code).toBe(3);
    expect((await snap('khong-co/app', '--frame', 'S07')).code).toBe(3);
    expect(fake.calls).toEqual([]);
  });

  it('mã 3: file HTML của frame mất đi', async () => {
    await rm(join(dir, 'screens/S07/het-gio.html'));
    const result = await snap(REF, '--frame', 'S07@het-gio', '--theme', 'light');
    expect(result.code).toBe(3);
    expect(result.err.error).toMatchObject({ code: 'FILE_MISSING', file: 'screens/S07/het-gio.html' });
  });

  it('mã 4: theme không thuộc project; frame render lỗi', async () => {
    const theme = await snap(REF, '--frame', 'S07', '--theme', 'sepia');
    expect(theme.code).toBe(4);
    expect(theme.err.error.code).toBe('INVALID_THEME');
    expect(fake.calls).toEqual([]);

    fake.render = async () => {
      throw new RenderError('RENDER_SCRIPT_ERROR', 'screens/S07/index.html', 'Script lỗi');
    };
    const broken = await snap(REF, '--frame', 'S07', '--theme', 'light', '--out', join(dir, 'ra'));
    expect(broken.code).toBe(4);
    expect(broken.err.error).toMatchObject({ code: 'RENDER_SCRIPT_ERROR', message: 'Script lỗi' });
  });

  it('mã 1: thiếu --frame, thiếu tham chiếu, tuỳ chọn lạ', async () => {
    for (const argv of [[REF], [], ['--frame', 'S07'], [REF, '--frame'], [REF, '--frame', 'S07', '--full-page']]) {
      const result = await snap(...argv);
      expect(result.code, argv.join(' ')).toBe(1);
      expect(result.err.error.code).toBe('USAGE');
    }
    expect(fake.calls).toEqual([]);
  });
});
