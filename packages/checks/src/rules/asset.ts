import { realpath } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { collectNodeRects, nodeIdOf } from '../dom.js';
import { collectCssSources, findCssUrls, isNetworkUrl } from '../static-css.js';
import type { CheckContext, CheckRule, RawFinding, Rect } from '../types.js';
import { locate, type Located } from './probes.js';

/** Ảnh có kích thước tự nhiên từ 1.5 đến 2 lần kích thước hiển thị (màn 2×); sai số cho làm tròn pixel. */
const MIN_IMAGE_RATIO = 1.5;
const MAX_IMAGE_RATIO = 2;
const RATIO_TOLERANCE = 0.05;
/** Thời gian chờ font tải xong trước khi đo font thật dùng. */
const FONT_WAIT_MS = 3000;

const at = (located: Located) => ({ ...(located.node ? { node: located.node } : {}), rect: located.rect });

interface ImageProbe extends Located {
  kind: 'img' | 'background';
  /** Địa chỉ ảnh đã resolve (`file:///…`); rỗng khi `<img>` không có `src`. */
  url: string;
  loaded: boolean;
  naturalWidth: number;
  naturalHeight: number;
  /** Cỡ hiển thị (px CSS): hộp của `<img>`, hoặc vùng nền của phần tử có `background-image`. */
  displayWidth: number;
  displayHeight: number;
  /** `object-fit` của `<img>`, hoặc `background-size` của nền. */
  fit: string;
}

/** Mọi ảnh nhìn thấy: `<img>` và `background-image: url()`. Một lần cho mỗi lượt chạy. */
function imageProbes(page: Page, ctx: CheckContext): Promise<ImageProbe[]> {
  return ctx.memo('probe:image', async () => {
    const raw = await page.evaluate(async () => {
      const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      const locate = (element: Element) => {
        const owner = element.closest('[data-node]') ?? element;
        const box = owner.getBoundingClientRect();
        return { node: owner.getAttribute('data-node'), rect: { x: box.x, y: box.y, width: box.width, height: box.height }, selector: describe(element) };
      };
      const loads = new Map<string, Promise<{ loaded: boolean; naturalWidth: number; naturalHeight: number }>>();
      const load = (url: string) => {
        let value = loads.get(url);
        if (!value) {
          value = new Promise((done) => {
            const image = new Image();
            const finish = () => done({ loaded: image.naturalWidth > 0, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight });
            image.onload = finish;
            image.onerror = finish;
            image.src = url;
          });
          loads.set(url, value);
        }
        return value;
      };

      const result = [];
      for (const element of document.body.querySelectorAll('*')) {
        if (element.closest('script, style, noscript, template') || !element.checkVisibility({ visibilityProperty: true })) continue;
        const style = getComputedStyle(element);
        if (element instanceof HTMLImageElement) {
          const rect = element.getBoundingClientRect();
          result.push({
            kind: 'img' as const,
            url: element.currentSrc || element.src,
            loaded: element.complete && element.naturalWidth > 0,
            naturalWidth: element.naturalWidth,
            naturalHeight: element.naturalHeight,
            displayWidth: rect.width,
            displayHeight: rect.height,
            fit: style.objectFit,
            located: locate(element),
          });
        }
        for (const [, , url] of style.backgroundImage.matchAll(/url\((["']?)(.*?)\1\)/g)) {
          if (!url) continue;
          result.push({
            kind: 'background' as const,
            url,
            ...(await load(url)),
            displayWidth: element.clientWidth,
            displayHeight: element.clientHeight,
            fit: style.backgroundSize,
            located: locate(element),
          });
        }
      }
      return result;
    });
    return raw.map(({ located, ...probe }) => ({ ...probe, ...locate(located) }));
  });
}

/** Đường dẫn trong `assets/` của một ảnh nội bộ (`images/cover/a.png`); `undefined` nếu ảnh không phải file trong project. */
async function assetPath(ctx: CheckContext, url: string): Promise<string | null | undefined> {
  if (!url.startsWith('file:')) return undefined;
  const real = (path: string) => realpath(path).catch(() => resolve(path));
  const assets = await real(resolve(ctx.projectDir, 'assets'));
  const path = relative(assets, await real(fileURLToPath(url)));
  // Ảnh nằm ngoài assets/ thì không thể có dòng trong SOURCES.json.
  return path.startsWith('..') ? null : path.split('\\').join('/');
}

/** Tỉ lệ kích thước tự nhiên trên kích thước hiển thị theo cách ảnh được đặt vào hộp; `undefined` khi không xác định được. */
function imageRatio(image: ImageProbe): number | undefined {
  if (/\.svg(?:[?#]|$)/i.test(image.url) || image.displayWidth <= 0 || image.displayHeight <= 0) return undefined;
  const x = image.naturalWidth / image.displayWidth;
  const y = image.naturalHeight / image.displayHeight;
  if (image.kind === 'background') return image.fit === 'cover' ? Math.min(x, y) : image.fit === 'contain' ? Math.max(x, y) : undefined;
  if (image.fit === 'cover') return Math.min(x, y);
  if (image.fit === 'contain' || image.fit === 'scale-down') return Math.max(x, y);
  return image.fit === 'none' ? 1 : x;
}

const shortUrl = (url: string) => (url === '' ? '(không có src)' : url.split('/').slice(-3).join('/'));

type PlatformFont = {
  familyName: string;
  isCustomFont: boolean;
  glyphCount: number;
};

interface FontProbe extends Located {
  isIcon: boolean;
  text: string;
  fonts: PlatformFont[];
}

/**
 * Font thật dùng để vẽ chữ của từng phần tử lá có chữ, hỏi bằng CDP `CSS.getPlatformFontsForNode`.
 * `document.fonts.check` không dùng để phát hiện rơi về font dự phòng (nó trả `true` cả khi đã rơi), chỉ để chờ font tải xong.
 */
function fontProbes(page: Page, ctx: CheckContext): Promise<{ probes: FontProbe[]; declared: Set<string> }> {
  return ctx.memo('probe:font', async () => {
    const MARK = 'data-studio-font-probe';
    const prepared = await page.evaluate((mark) => {
      const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      const items = [];
      for (const element of document.body.querySelectorAll('*')) {
        if (element.closest('script, style, noscript, template') || !element.checkVisibility({ visibilityProperty: true })) continue;
        const isIcon = element.matches('.icon');
        if (element.closest('.icon') && !isIcon) continue;
        const text = isIcon
          ? (element.textContent ?? '').trim()
          : Array.from(element.childNodes)
              .filter((child) => child.nodeType === Node.TEXT_NODE)
              .map((child) => child.textContent ?? '')
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
        if (text === '') continue;
        const style = getComputedStyle(element);
        element.setAttribute(mark, String(items.length));
        const owner = element.closest('[data-node]') ?? element;
        const box = owner.getBoundingClientRect();
        items.push({
          located: { node: owner.getAttribute('data-node'), rect: { x: box.x, y: box.y, width: box.width, height: box.height }, selector: describe(element) },
          isIcon,
          text,
          font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
        });
      }
      return { items, declared: Array.from(document.fonts, (face) => face.family.replace(/^["']|["']$/g, '').toLowerCase()) };
    }, MARK);

    const clean = () => page.evaluate((mark) => document.querySelectorAll(`[${mark}]`).forEach((element) => element.removeAttribute(mark)), MARK);
    try {
      await page.evaluate(
        async ({ fonts, wait }) => {
          const specs = fonts.filter((spec, index) => fonts.findIndex((other) => other.font === spec.font && other.text === spec.text) === index);
          await Promise.all(specs.map((spec) => document.fonts.load(spec.font, spec.text).catch(() => [])));
          const deadline = Date.now() + wait;
          while (Date.now() < deadline && !specs.every((spec) => { try { return document.fonts.check(spec.font, spec.text); } catch { return true; } })) {
            await new Promise((done) => setTimeout(done, 50));
          }
        },
        { fonts: prepared.items.map(({ font, text }) => ({ font, text })), wait: FONT_WAIT_MS },
      );
      const session = await page.context().newCDPSession(page);
      try {
        await session.send('DOM.enable');
        await session.send('CSS.enable');
        const { root } = await session.send('DOM.getDocument', { depth: 0 });
        const { nodeIds } = await session.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: `[${MARK}]` });
        if (nodeIds.length !== prepared.items.length) throw new Error(`Đo font: tìm thấy ${nodeIds.length} phần tử, cần ${prepared.items.length}`);
        const probes = await Promise.all(
          nodeIds.map(async (nodeId, index): Promise<FontProbe> => {
            const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
            const item = prepared.items[index] as (typeof prepared.items)[number];
            return {
              ...locate(item.located),
              isIcon: item.isIcon,
              text: item.text,
              fonts: fonts.map(({ familyName, isCustomFont, glyphCount }) => ({ familyName, isCustomFont, glyphCount })),
            };
          }),
        );
        return { probes, declared: new Set(prepared.declared) };
      } finally {
        await session.detach().catch(() => undefined);
      }
    } finally {
      await clean();
    }
  });
}

const snippet = (text: string) => (text.length > 40 ? `${text.slice(0, 39)}…` : text);

const describeFonts = (fonts: PlatformFont[]) => fonts.map((font) => `${font.familyName} (${font.glyphCount} glyph)`).join(', ');

interface NetworkUse {
  url: string;
  where: string;
  node?: string;
  rect?: Rect;
  file?: string;
  line?: number;
}

/** Tài nguyên từ mạng nằm trong HTML đang hiển thị: `src`, `srcset`, `poster`, `<link>` tài nguyên, `href` của `<use>`/`<image>`. */
async function htmlNetworkUses(page: Page): Promise<NetworkUse[]> {
  const raw = await page.evaluate(() => {
    const LINK = /\b(?:stylesheet|icon|preload|prefetch|preconnect|dns-prefetch|modulepreload|manifest)\b/i;
    const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
    const uses: { url: string; where: string; located: { node: string | null; rect: { x: number; y: number; width: number; height: number }; selector: string } }[] = [];
    for (const element of document.querySelectorAll('[src], [srcset], [poster], [data], link[href], image[href], use[href]')) {
      const owner = element.closest('[data-node]') ?? element;
      const box = owner.getBoundingClientRect();
      const located = { node: owner.getAttribute('data-node'), rect: { x: box.x, y: box.y, width: box.width, height: box.height }, selector: describe(element) };
      const add = (attribute: string, url: string) => uses.push({ url: url.trim(), where: `<${describe(element)}> ${attribute}`, located });
      for (const attribute of ['src', 'poster', 'data']) if (element.hasAttribute(attribute) && element.tagName !== 'A') add(attribute, element.getAttribute(attribute) ?? '');
      for (const entry of (element.getAttribute('srcset') ?? '').split(',')) if (entry.trim()) add('srcset', entry.trim().split(/\s+/)[0] ?? '');
      if (element.matches('link[href]') && LINK.test(element.getAttribute('rel') ?? '')) add('href', element.getAttribute('href') ?? '');
      if (element.matches('image[href], use[href]')) add('href', element.getAttribute('href') ?? '');
    }
    return uses;
  });
  return raw.map(({ located, ...use }) => {
    const { node, rect } = locate(located);
    return { ...use, ...(node ? { node } : {}), rect };
  });
}

export const assetRules: CheckRule[] = [
  {
    id: 'C-ASSET-01',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      return (await imageProbes(page, ctx))
        .filter((image) => !image.loaded)
        .map((image) => ({
          ...at(image),
          measured: { element: image.selector, url: image.url === '' ? null : image.url, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight },
          expected: 'ảnh tải được và có kích thước > 0',
          message: `Ảnh <${image.selector}> ${image.url === '' ? 'không có src' : `không tải được hoặc rỗng (${shortUrl(image.url)})`}.`,
          fix: 'Sửa đường dẫn tới file có thật trong assets/images/, hoặc thay bằng ảnh hợp lệ.',
        }));
    },
  },
  {
    id: 'C-ASSET-02',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const listed = new Set((ctx.sources?.sources ?? []).map((source) => source.file));
      const findings: RawFinding[] = [];
      for (const image of await imageProbes(page, ctx)) {
        const path = await assetPath(ctx, image.url);
        // Ảnh từ mạng là việc của C-ASSET-05; data:/blob: không có file để ghi nguồn.
        if (path === undefined || (path !== null && listed.has(path))) continue;
        findings.push({
          ...at(image),
          measured: { url: shortUrl(image.url), file: path },
          expected: 'mọi ảnh có một dòng trong assets/SOURCES.json',
          message: path === null ? `Ảnh <${image.selector}> nằm ngoài assets/ nên không có nguồn ghi nhận (${shortUrl(image.url)}).` : `Ảnh ${path} chưa có dòng trong SOURCES.json.`,
          fix: 'Đặt ảnh vào assets/images/<vai-trò>/ và thêm dòng {file, role, url, author, license, retrievedAt} vào assets/SOURCES.json.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-ASSET-03',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const { probes, declared } = await fontProbes(page, ctx);
      const findings: RawFinding[] = [];
      for (const probe of probes) {
        // Font từ @font-face của trang (isCustomFont) hoặc có tên trong danh sách khai báo là font khai báo.
        const isDeclared = (font: PlatformFont) => font.isCustomFont || declared.has(font.familyName.toLowerCase());
        const fallback = probe.fonts.filter((font) => font.glyphCount > 0 && !isDeclared(font));
        const iconGlyphs = probe.fonts.filter(isDeclared).reduce((sum, font) => sum + font.glyphCount, 0);
        if (fallback.length === 0 && !(probe.isIcon && iconGlyphs !== 1)) continue;
        const measured = { element: probe.selector, text: snippet(probe.text), fonts: probe.fonts, declared: [...declared] };
        if (fallback.length > 0) {
          findings.push({
            ...at(probe),
            measured,
            expected: 'mọi chữ được vẽ bằng font khai báo, không rơi về font dự phòng',
            message: `${probe.isIcon ? 'Icon' : 'Chữ'} "${snippet(probe.text)}" rơi về font dự phòng ${describeFonts(fallback)}, ngoài font khai báo.`,
            fix: 'Đóng gói font phủ đủ glyph của contentLanguage (tiếng Việt cần đủ dấu chồng) vào system/fonts/ và khai @font-face cho đủ các subset.',
          });
        } else {
          findings.push({
            ...at(probe),
            measured,
            expected: 'icon hiện đúng một glyph (tên ligature hợp lệ)',
            message: `Icon "${snippet(probe.text)}" hiện ${iconGlyphs} glyph thay vì 1: tên không phải ligature của Material Symbols Rounded.`,
            fix: 'Dùng đúng tên icon của Material Symbols Rounded (chữ thường, gạch dưới), ví dụ close, arrow_back.',
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'C-ASSET-04',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const findings: RawFinding[] = [];
      for (const image of await imageProbes(page, ctx)) {
        if (!image.loaded) continue;
        const ratio = imageRatio(image);
        if (ratio === undefined || (ratio <= MAX_IMAGE_RATIO + RATIO_TOLERANCE && ratio >= MIN_IMAGE_RATIO - RATIO_TOLERANCE)) continue;
        const size = `${image.naturalWidth} × ${image.naturalHeight}`;
        const shown = `${Math.round(image.displayWidth * 100) / 100} × ${Math.round(image.displayHeight * 100) / 100}`;
        const rounded = Math.round(ratio * 100) / 100;
        findings.push({
          ...at(image),
          measured: { ratio: rounded, natural: size, displayed: shown, url: shortUrl(image.url) },
          expected: `kích thước ảnh từ ${MIN_IMAGE_RATIO} đến ${MAX_IMAGE_RATIO} lần kích thước hiển thị`,
          message: `Ảnh <${image.selector}> cỡ ${size}, hiển thị ${shown} (${rounded}×): ${ratio > MAX_IMAGE_RATIO ? 'lớn' : 'nhỏ'} hơn mức ${ratio > MAX_IMAGE_RATIO ? MAX_IMAGE_RATIO : MIN_IMAGE_RATIO}×.`,
          fix: `Xuất ảnh có cỡ khoảng 2 lần kích thước hiển thị (${Math.round(image.displayWidth * 2)} px chiều rộng).`,
        });
      }
      return findings;
    },
  },
  {
    id: 'C-ASSET-05',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const uses: NetworkUse[] = (await htmlNetworkUses(page)).filter((use) => isNetworkUrl(use.url));
      // Quét tĩnh nguồn CSS, kể cả @font-face không có phần tử nào dùng tới.
      const nodeRects = new Map<string, Rect>();
      for (const source of await collectCssSources(page, ctx)) {
        for (const css of findCssUrls(source)) {
          if (!isNetworkUrl(css.url)) continue;
          const node = nodeIdOf(source.node);
          if (node && nodeRects.size === 0) for (const [id, rect] of await ctx.memo('node-rects', () => collectNodeRects(page))) nodeRects.set(id, rect);
          const rect = node ? nodeRects.get(node) : undefined;
          uses.push({
            url: css.url,
            where: css.where === 'font-face' ? '@font-face' : css.where === 'import' ? '@import' : `url() trong ${css.property ?? 'CSS'}`,
            ...(node ? { node } : {}),
            ...(rect ? { rect } : {}),
            file: source.file,
            ...(css.line ? { line: css.line } : {}),
          });
        }
      }
      return uses.map((use): RawFinding => ({
        ...(use.node ? { node: use.node } : {}),
        rect: use.rect ?? ctx.frameRect,
        measured: { url: use.url, in: use.where, ...(use.file ? { file: use.file } : {}), ...(use.line ? { line: use.line } : {}) },
        expected: 'không tài nguyên từ mạng; mọi thứ nằm trong project',
        message: `Tài nguyên từ mạng trong ${use.where}: ${use.url}`,
        fix: 'Tải tài nguyên về project (font vào system/fonts/, ảnh vào assets/images/) và dùng đường dẫn tương đối.',
      }));
    },
  },
];
