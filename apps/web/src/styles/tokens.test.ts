import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildStudioTokensCss, type StudioTokens } from './build-tokens.js';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const tokens = JSON.parse(read('./studio-tokens.json')) as StudioTokens;
const css = read('./tokens.css');

/** Khối khai báo của một selector: `--tên: giá trị`. */
function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `không có khối ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/^\s*(--[\w-]+|color-scheme):\s*(.+);$/gm)].map((match) => [match[1] as string, match[2] as string]));
}

describe('token của Studio (spec của mockup làm lại visual)', () => {
  it('tokens.css khớp bộ sinh: sửa studio-tokens.json thì phải chạy `npm run tokens:build -w @studio/web`', () => {
    expect(css).toBe(buildStudioTokensCss(tokens));
  });

  it('theme sáng và tối đều có đủ các biến màu của mockup, giá trị đúng từng theme', () => {
    const light = block(':root[data-studio-theme="light"]');
    const dark = block(':root[data-studio-theme="dark"]');
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
    expect(Object.keys(light)).toHaveLength(Object.keys(tokens.color).length + 1);
    expect(light['--color-canvas']).toBe('#E8E8EB');
    expect(dark['--color-canvas']).toBe('#0C0C0F');
    expect(light['--color-accent']).toBe('#5B45E8');
    expect(dark['--color-accent']).toBe('#9D8CFF');
    expect(light['--color-text']).toBe('#17171C');
    expect(dark['--color-text']).toBe('#EDEDF0');
    expect(light['color-scheme']).toBe('light');
    expect(dark['color-scheme']).toBe('dark');
  });

  it('theme của Studio dùng thuộc tính riêng, không đụng data-theme của app được thiết kế', () => {
    expect(css).not.toMatch(/data-theme/);
    expect(css).toContain('data-studio-theme');
  });

  it('khoảng cách, bo góc, chữ khớp mockup', () => {
    const root = block(':root');
    expect(root['--space-xxs']).toBe('4px');
    expect(root['--space-section']).toBe('240px');
    expect(root['--radius-lg']).toBe('12px');
    expect(root['--radius-full']).toBe('999px');
    expect(root['--text-body-size']).toBe('13px');
    expect(root['--text-display-line']).toBe('36px');
    expect(root['--shadow-e1']).toContain('var(--color-shadow)');
  });

  it('bảng animation thành token: thời lượng và easing đúng bảng', () => {
    const root = block(':root');
    expect(root).toMatchObject({
      '--dur-fast': '120ms',
      '--dur-base': '160ms',
      '--dur-moderate': '200ms',
      '--dur-camera': '240ms',
      '--dur-slide': '240ms',
      '--dur-flash': '400ms',
      '--dur-spin': '800ms',
      '--dur-shimmer': '1600ms',
      '--delay-tooltip': '400ms',
      '--ease-standard': 'cubic-bezier(0.2,0,0,1)',
      '--ease-spring': 'cubic-bezier(0.32,1.2,0.6,1)',
      '--ease-exit': 'cubic-bezier(0.4,0,1,1)',
    });
  });

  it('prefers-reduced-motion đưa mọi thời lượng về 0', () => {
    const start = css.indexOf('@media (prefers-reduced-motion: reduce)');
    expect(start).toBeGreaterThanOrEqual(0);
    const reduced = css.slice(start);
    for (const name of Object.keys(tokens.motion.duration)) expect(reduced).toContain(`--dur-${name}: 0ms;`);
  });

  it('components.css tắt animation và transition khi giảm chuyển động', () => {
    const components = read('./components.css');
    expect(components).toMatch(/@media \(prefers-reduced-motion:reduce\)\{[^}]*animation:none!important;transition:none!important/);
  });

  it('components.css chỉ dùng biến token, không viết cứng màu hex', () => {
    const components = read('./components.css');
    expect(components.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });

  it('màu overlay --ov-* sinh từ token của từng theme và không viết cứng ở app.css', () => {
    const light = block(':root, [data-app-theme="light"]');
    const dark = block('[data-app-theme="dark"]');
    expect(light).toEqual({
      '--ov-accent': tokens.color['accent']?.$value.light,
      '--ov-on-accent': tokens.color['on-status']?.$value.light,
      '--ov-error': tokens.color['error']?.$value.light,
      '--ov-on-error': tokens.color['on-status']?.$value.light,
    });
    expect(dark).toEqual({
      '--ov-accent': tokens.color['accent']?.$value.dark,
      '--ov-on-accent': tokens.color['on-status']?.$value.dark,
      '--ov-error': tokens.color['error']?.$value.dark,
      '--ov-on-error': tokens.color['on-status']?.$value.dark,
    });
    expect(read('./app.css').match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
});
