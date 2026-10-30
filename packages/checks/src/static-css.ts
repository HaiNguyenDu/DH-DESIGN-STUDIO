import { dirname, relative, resolve, sep } from 'node:path';
import { generate, parse, walk, type CssNode } from 'css-tree';
import type { Page } from 'playwright';
import { readIfExists } from './project-data.js';
import type { CheckContext } from './types.js';

/** Quét tĩnh nguồn HTML/CSS của frame bằng css-tree. Dùng chung cho C-CONTRACT-05 và C-ASSET-05. */

export interface CssSource {
  origin: 'style-element' | 'style-attribute' | 'file';
  /** Nơi có đoạn CSS: file CSS (tính từ thư mục project) hoặc file HTML chứa `<style>` / `style=""`. */
  file: string;
  css: string;
  /** `style=""` là danh sách khai báo, còn lại là stylesheet. */
  context: 'stylesheet' | 'declarationList';
  /** `data-node` hợp lệ gần nhất của phần tử mang `style=""`. */
  node?: string;
}

interface HtmlParts {
  styles: string[];
  styleAttributes: { css: string; node: string | null }[];
  stylesheets: string[];
  scripts: string[];
}

/** Phân tích nguồn HTML bằng DOMParser của Chromium (không chạy script), nên đúng như trình duyệt hiểu. */
export function parseHtmlSource(page: Page, html: string): Promise<HtmlParts> {
  return page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'text/html');
    return {
      styles: Array.from(doc.querySelectorAll('style'), (style) => style.textContent ?? ''),
      styleAttributes: Array.from(doc.querySelectorAll('[style]'), (element) => ({
        css: element.getAttribute('style') ?? '',
        node: element.closest('[data-node]')?.getAttribute('data-node') ?? null,
      })),
      stylesheets: Array.from(doc.querySelectorAll('link[href]'), (link) => ({ rel: (link.getAttribute('rel') ?? '').toLowerCase(), href: link.getAttribute('href') ?? '' }))
        .filter((link) => link.rel.split(/\s+/).includes('stylesheet'))
        .map((link) => link.href),
      scripts: Array.from(doc.querySelectorAll('script'), (script) => script.outerHTML.slice(0, 120)),
    };
  }, html);
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** URL đi ra ngoài máy: có giao thức mạng hoặc bắt đầu bằng `//`. `data:` và `blob:` nằm trong chính trang nên không tính. */
export const isNetworkUrl = (url: string): boolean => url.startsWith('//') || (SCHEME.test(url) && !/^(?:data|blob|file|about):/i.test(url));

const MAX_IMPORT_DEPTH = 5;

/**
 * Mọi đoạn CSS của frame: `<style>`, `style=""`, stylesheet nội bộ được `<link>` và `@import` (theo đệ quy).
 * Stylesheet từ mạng không đọc được nên không có ở đây; địa chỉ của nó nằm trong `parseHtmlSource().stylesheets`.
 */
export async function collectCssSources(page: Page, ctx: CheckContext): Promise<CssSource[]> {
  return ctx.memo('css-sources', async () => {
    const html = await ctx.source();
    if (!ctx.frameFile) return [];
    const parts = await ctx.memo('html-parts', () => parseHtmlSource(page, html));
    const htmlFile = relative(ctx.projectDir, ctx.frameFile).split(sep).join('/');
    const sources: CssSource[] = [
      ...parts.styles.map((css): CssSource => ({ origin: 'style-element', file: htmlFile, css, context: 'stylesheet' })),
      ...parts.styleAttributes.map(({ css, node }): CssSource => ({ origin: 'style-attribute', file: htmlFile, css, context: 'declarationList', ...(node ? { node } : {}) })),
    ];
    const seen = new Set<string>();
    const root = resolve(ctx.projectDir);
    const addFile = async (href: string, from: string, depth: number): Promise<void> => {
      if (isNetworkUrl(href) || SCHEME.test(href) || depth > MAX_IMPORT_DEPTH) return;
      const path = resolve(dirname(from), href.split(/[?#]/)[0] ?? '');
      if (seen.has(path) || !(path + sep).startsWith(root + sep)) return;
      seen.add(path);
      const css = await readIfExists(path);
      if (css === undefined) return;
      sources.push({ origin: 'file', file: relative(root, path).split(sep).join('/'), css, context: 'stylesheet' });
      for (const target of importTargets(css)) await addFile(target, path, depth + 1);
    };
    for (const href of parts.stylesheets) await addFile(href, ctx.frameFile, 0);
    for (const style of parts.styles) for (const target of importTargets(style)) await addFile(target, ctx.frameFile, 1);
    return sources;
  });
}

const parseSource = (source: CssSource) =>
  parse(source.css, { positions: true, context: source.context === 'declarationList' ? 'declarationList' : 'stylesheet', onParseError: () => undefined });

const importTargets = (css: string): string[] => {
  const targets: string[] = [];
  walk(parse(css, { onParseError: () => undefined }), {
    visit: 'Atrule',
    enter(atrule) {
      if (atrule.name.toLowerCase() !== 'import' || !atrule.prelude) return;
      walk(atrule.prelude, (node) => {
        if (node.type === 'Url' || node.type === 'String') targets.push(node.value);
      });
    },
  });
  return targets;
};

export interface CssUrl {
  url: string;
  /** Nơi đặt URL: `@font-face`, `@import` hay khai báo thường. */
  where: 'font-face' | 'import' | 'declaration';
  property?: string;
  line?: number;
}

/** Mọi `url(...)` và `@import` của một đoạn CSS, kể cả trong `@font-face` không ai dùng tới. */
export function findCssUrls(source: CssSource): CssUrl[] {
  const urls: CssUrl[] = [];
  walk(parseSource(source), function (node) {
    if (node.type === 'Atrule' && node.name.toLowerCase() === 'import' && node.prelude) {
      walk(node.prelude, (child) => {
        if (child.type === 'Url' || child.type === 'String') urls.push({ url: child.value, where: 'import', ...(node.loc ? { line: node.loc.start.line } : {}) });
      });
      return walk.skip;
    }
    if (node.type !== 'Url') return;
    const declaration = this.declaration;
    urls.push({
      url: node.value,
      where: this.atrule?.name.toLowerCase() === 'font-face' ? 'font-face' : 'declaration',
      ...(declaration ? { property: declaration.property } : {}),
      ...(node.loc ? { line: node.loc.start.line } : {}),
    });
  });
  return urls;
}

export interface CssViolation {
  kind: 'media-query' | 'position' | 'negative-margin' | 'text-transform' | 'font-size-unit';
  /** Selector của luật chứa khai báo (không có với `@media` và `style=""`). */
  selector?: string;
  property?: string;
  value?: string;
  line?: number;
}

const MARGIN = /^margin(?:-(?:top|right|bottom|left|inline|inline-start|inline-end|block|block-start|block-end))?$/;
const RELATIVE_UNITS = new Set(['vw', 'vh', 'vmin', 'vmax', 'svw', 'svh', 'lvw', 'lvh', 'dvw', 'dvh']);
const NEUTRAL_KEYWORDS = new Set(['none', 'inherit', 'initial', 'unset', 'revert', 'revert-layer']);

/**
 * Phần "không được dùng" của docs/03 mục 6.3 mà luật C-STYLE không bắt ở trạng thái đã render: media query,
 * `position: sticky | fixed`, margin âm, `text-transform`, cỡ chữ theo vw/vh/%. Gradient, filter, transform,
 * animation và `::before`/`::after` thuộc C-STYLE; màu, cỡ, khoảng cách gõ tay thuộc C-TOK.
 */
export function findContractViolations(source: CssSource): CssViolation[] {
  const violations: CssViolation[] = [];
  walk(parseSource(source), function (node) {
    const line = node.loc ? { line: node.loc.start.line } : {};
    if (node.type === 'Atrule' && node.name.toLowerCase() === 'media') {
      violations.push({ kind: 'media-query', value: node.prelude ? generate(node.prelude) : '', ...line });
      return;
    }
    if (node.type !== 'Declaration') return;
    const property = node.property.toLowerCase();
    // `generate` bỏ khoảng trắng ("0 -4px" thành "0-4px"), nên giá trị hiển thị lấy nguyên văn từ nguồn.
    const value = node.value.loc ? source.css.slice(node.value.loc.start.offset, node.value.loc.end.offset).trim() : generate(node.value as CssNode).trim();
    const selector = this.rule ? generate(this.rule.prelude).trim() : undefined;
    const base = { ...(selector ? { selector } : {}), property, value, ...line };
    if (property === 'position' && /^(?:sticky|fixed)$/i.test(value)) violations.push({ kind: 'position', ...base });
    else if (MARGIN.test(property) && hasNegativeNumber(node.value as CssNode)) violations.push({ kind: 'negative-margin', ...base });
    else if (property === 'text-transform' && !NEUTRAL_KEYWORDS.has(value.toLowerCase())) violations.push({ kind: 'text-transform', ...base });
    else if (property === 'font-size' && usesRelativeUnit(node.value as CssNode)) violations.push({ kind: 'font-size-unit', ...base });
  });
  return violations;
}

/** Có số âm trong giá trị, kể cả trong `calc()`. */
function hasNegativeNumber(value: CssNode): boolean {
  let found = false;
  walk(value, (node) => {
    if ((node.type === 'Dimension' || node.type === 'Number' || node.type === 'Percentage') && Number(node.value) < 0) found = true;
  });
  return found;
}

function usesRelativeUnit(value: CssNode): boolean {
  let found = false;
  walk(value, (node) => {
    if (node.type === 'Percentage' || (node.type === 'Dimension' && RELATIVE_UNITS.has(node.unit.toLowerCase()))) found = true;
  });
  return found;
}
