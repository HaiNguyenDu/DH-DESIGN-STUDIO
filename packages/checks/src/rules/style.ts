import type { Page } from 'playwright';
import { parseComputedColor, rgbHex, type Rgb, type Rgba } from '../color.js';
import { hiddenTextShot } from '../pixels.js';
import type { CheckContext, CheckRule, RawFinding } from '../types.js';
import { locate, normalizeCss, type Located } from './probes.js';

/** Điểm ảnh coi là "gần màu nhấn" khi cách màu nhấn không quá chừng này (khoảng cách RGB, tối đa 441). */
const ACCENT_TOLERANCE = 16;
const ACCENT_MAX_SHARE = 0.1;

const at = (located: Located) => ({ ...(located.node ? { node: located.node } : {}), rect: located.rect });

const label = (probe: StyleProbe) => `<${probe.selector}${probe.pseudo ?? ''}>`;

interface StyleProbe extends Located {
  /** Có khi là phần tử sinh ra bởi `::before` hoặc `::after`. */
  pseudo?: '::before' | '::after';
  /** `thuộc-tính: giá trị` của mỗi thuộc tính ảnh chứa gradient. */
  gradients: string[];
  effects: { property: string; value: string }[];
  boxShadow: string;
  textShadow: string;
  /** `transform`, `translate`, `rotate`, `scale`, `animation-name` khác giá trị trung tính. */
  motion: { property: string; value: string }[];
  /** Phần tử sinh ra có chữ hoặc có hộp vẽ được (nền, viền) với kích thước dương. */
  generatedVisible: boolean;
  generatedContent: string;
}

/** Đo style tính được của mọi phần tử nhìn thấy và của `::before`, `::after` có sinh hộp. Một lần cho mỗi lượt chạy. */
function styleProbes(page: Page, ctx: CheckContext): Promise<StyleProbe[]> {
  return ctx.memo('probe:style', async () => {
    const raw = await page.evaluate(() => {
      type R = { x: number; y: number; width: number; height: number };
      const box = (rect: DOMRectReadOnly): R => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
      const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      const isClear = (color: string) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';
      const shorten = (value: string) => (value.length > 100 ? `${value.slice(0, 99)}…` : value);
      const differs = (style: CSSStyleDeclaration, pairs: string[][]) =>
        pairs.flatMap(([property, neutral]) => {
          const value = style.getPropertyValue(property as string);
          return value !== '' && value !== neutral ? [{ property: property as string, value: shorten(value) }] : [];
        });
      const read = (style: CSSStyleDeclaration) => ({
        gradients: ['background-image', 'border-image-source', 'mask-image'].flatMap((property) => {
          const value = style.getPropertyValue(property);
          return /gradient\(/i.test(value) ? [`${property}: ${shorten(value)}`] : [];
        }),
        effects: differs(style, [['backdrop-filter', 'none'], ['filter', 'none'], ['mix-blend-mode', 'normal']]),
        boxShadow: style.boxShadow,
        textShadow: style.textShadow,
        motion: differs(style, [['transform', 'none'], ['translate', 'none'], ['rotate', 'none'], ['scale', 'none'], ['animation-name', 'none']]),
      });
      const notable = (item: ReturnType<typeof read>) =>
        item.gradients.length > 0 || item.effects.length > 0 || item.boxShadow !== 'none' || item.textShadow !== 'none' || item.motion.length > 0;

      const result: (ReturnType<typeof read> & {
        located: { node: string | null; rect: R; selector: string };
        pseudo?: string;
        generatedVisible: boolean;
        generatedContent: string;
      })[] = [];
      for (const element of document.body.querySelectorAll('*')) {
        if (element.closest('script, style, noscript, template') || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const owner = element.closest('[data-node]') ?? element;
        const located = { node: owner.getAttribute('data-node'), rect: box(owner.getBoundingClientRect()), selector: describe(element) };
        const own = read(getComputedStyle(element));
        if (notable(own)) result.push({ ...own, located, generatedVisible: false, generatedContent: '' });
        for (const pseudo of ['::before', '::after']) {
          const style = getComputedStyle(element, pseudo);
          if (style.content === 'none' || style.content === 'normal' || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
          const text = style.content.startsWith('"') ? style.content.slice(1, -1) : style.content;
          const border = ['Top', 'Right', 'Bottom', 'Left'].some((side) => {
            const kind = style.getPropertyValue(`border-${side.toLowerCase()}-style`);
            return Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && kind !== 'none' && kind !== 'hidden';
          });
          const painted = !isClear(style.backgroundColor) || style.backgroundImage !== 'none' || border;
          const generatedVisible = text !== '' || (painted && Number.parseFloat(style.width) > 0 && Number.parseFloat(style.height) > 0);
          const item = read(style);
          if (generatedVisible || notable(item)) result.push({ ...item, located, pseudo, generatedVisible, generatedContent: shorten(style.content) });
        }
      }
      return result;
    });
    return raw.map(({ located, pseudo, ...probe }) => ({ ...probe, ...locate(located), ...(pseudo ? { pseudo: pseudo as StyleProbe['pseudo'] } : {}) }));
  });
}

interface Shadow {
  color: Rgba;
  spread: number;
  value: string;
}

/** Tách danh sách bóng tính được (`rgb(…) 0px 2px 8px 0px`, dấu phẩy ở ngoài ngoặc) thành từng lớp. */
function parseShadows(value: string): Shadow[] {
  if (value === 'none') return [];
  const layers: string[] = [];
  let depth = 0;
  let start = 0;
  for (const [index, char] of [...value].entries()) {
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if (char === ',' && depth === 0) {
      layers.push(value.slice(start, index));
      start = index + 1;
    }
  }
  layers.push(value.slice(start));
  return layers.flatMap((layer) => {
    const colorText = /(?:rgba?|color)\([^)]*\)/.exec(layer)?.[0];
    const color = colorText ? parseComputedColor(colorText) : undefined;
    if (!color) return [];
    const numbers = (layer.replace(colorText as string, '').match(/-?[\d.]+/g) ?? []).map(Number);
    return [{ color, spread: numbers[3] ?? 0, value: layer.trim() }];
  });
}

/** Độ bão hoà theo HSL, 0 đến 1. */
const saturation = ([r, g, b]: Rgb): number => {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const delta = max - min;
  return delta === 0 ? 0 : delta / (1 - Math.abs(max + min - 1));
};

const rgbKey = (rgb: Rgb) => rgb.join(',');

/** Màu nhấn của theme đang chạy: token `color.accent` (`default`, `pressed`), đã chuẩn hoá về RGB. */
async function accentColors(page: Page, ctx: CheckContext): Promise<Rgb[]> {
  const values = ['--color-accent-default', '--color-accent-pressed'].flatMap((name) => ctx.tokens.vars.get(name) ?? []);
  const normalized = await normalizeCss(page, 'color', values);
  return [...normalized].flatMap((color) => {
    const parsed = parseComputedColor(color);
    return parsed ? [parsed.rgb] : [];
  });
}

interface IconProbe extends Located {
  family: string;
  fill: number;
  /** Nhóm icon cùng tầng: các icon có cùng phần tử cha của mục chứa chúng (hàng, thanh tab, danh sách). */
  tier: number;
}

function iconProbes(page: Page, ctx: CheckContext): Promise<IconProbe[]> {
  return ctx.memo('probe:icon', async () => {
    const raw = await page.evaluate(() => {
      const tiers = new Map<Element | null, number>();
      return Array.from(document.body.querySelectorAll('.icon'), (element) => {
        if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return null;
        const style = getComputedStyle(element);
        const item = element.closest('button, a, li, [data-role]') ?? element;
        const container = item.parentElement;
        if (!tiers.has(container)) tiers.set(container, tiers.size);
        const owner = element.closest('[data-node]') ?? element;
        const box = owner.getBoundingClientRect();
        return {
          located: {
            node: owner.getAttribute('data-node'),
            rect: { x: box.x, y: box.y, width: box.width, height: box.height },
            selector: `${element.tagName.toLowerCase()}.icon`,
          },
          family: style.fontFamily,
          fill: Number.parseFloat(/["']?FILL["']?\s+(-?[\d.]+)/i.exec(style.fontVariationSettings)?.[1] ?? '0'),
          tier: tiers.get(container) ?? 0,
        };
      });
    });
    return raw.flatMap((entry) => (entry ? [{ family: entry.family, fill: entry.fill, tier: entry.tier, ...locate(entry.located) }] : []));
  });
}

const ICON_FAMILY = /material\s+symbols\s+rounded/i;

export const styleRules: CheckRule[] = [
  {
    id: 'C-STYLE-01',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      return (await styleProbes(page, ctx))
        .filter((probe) => probe.gradients.length > 0)
        .map((probe) => ({
          ...at(probe),
          measured: { element: label(probe), gradients: probe.gradients },
          expected: 'không có gradient',
          message: `${label(probe)} dùng gradient (${probe.gradients[0] ?? ''}).`,
          fix: 'Dùng màu đặc bằng token (var(--color-…)). Cần ảnh nền thì dùng ảnh thật có trong assets/.',
        }));
    },
  },
  {
    id: 'C-STYLE-02',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      return (await styleProbes(page, ctx))
        .filter((probe) => probe.effects.length > 0)
        .map((probe) => ({
          ...at(probe),
          measured: { element: label(probe), ...Object.fromEntries(probe.effects.map(({ property, value }) => [property, value])) },
          expected: 'không có backdrop-filter, filter, mix-blend-mode',
          message: `${label(probe)} dùng ${probe.effects.map(({ property, value }) => `${property}: ${value}`).join(', ')}.`,
          fix: 'Bỏ hiệu ứng. Cần lớp mờ thì dùng nền đặc bằng token, độ trong suốt dùng opacity.',
        }));
    },
  },
  {
    id: 'C-STYLE-03',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const probes = (await styleProbes(page, ctx)).filter((probe) => probe.boxShadow !== 'none' || probe.textShadow !== 'none');
      if (probes.length === 0) return [];
      const accent = new Set((await accentColors(page, ctx)).map(rgbKey));
      const findings: RawFinding[] = [];
      for (const probe of probes) {
        const glows = [
          ...parseShadows(probe.boxShadow).map((shadow) => ({ property: 'box-shadow', shadow })),
          ...parseShadows(probe.textShadow).map((shadow) => ({ property: 'text-shadow', shadow })),
        ].flatMap(({ property, shadow }) => {
          if (shadow.color.alpha === 0) return [];
          const sat = saturation(shadow.color.rgb);
          const reason = sat > 0.3 ? `độ bão hoà ${Math.round(sat * 100)}% (> 30%)` : shadow.spread > 0 && accent.has(rgbKey(shadow.color.rgb)) ? `bán kính lan ${shadow.spread}px với màu nhấn ${rgbHex(shadow.color.rgb)}` : undefined;
          return reason ? [{ property, value: shadow.value, reason }] : [];
        });
        if (glows.length === 0) continue;
        findings.push({
          ...at(probe),
          measured: { element: label(probe), shadows: glows.map(({ property, value }) => `${property}: ${value}`) },
          expected: 'bóng không có độ bão hoà màu > 30%, không lan (spread > 0) với màu nhấn',
          message: `${label(probe)} có glow: ${glows.map(({ property, reason }) => `${property} ${reason}`).join('; ')}.`,
          fix: 'Dùng bóng token (var(--shadow-card), var(--shadow-sheet)) hoặc bóng trung tính, không lan.',
        });
      }
      return findings;
    },
  },
  {
    id: 'C-STYLE-04',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const icons = await iconProbes(page, ctx);
      const findings: RawFinding[] = [];
      for (const icon of icons.filter((item) => !ICON_FAMILY.test(item.family))) {
        findings.push({
          ...at(icon),
          measured: { 'font-family': icon.family },
          expected: 'icon dùng font Material Symbols Rounded',
          message: `Icon <${icon.selector}> dùng font ${icon.family}, không phải Material Symbols Rounded.`,
          fix: "Dùng một bộ icon duy nhất: font-family: 'Material Symbols Rounded' trong class .icon.",
        });
      }
      const tiers = new Map<number, IconProbe[]>();
      for (const item of icons.filter((entry) => ICON_FAMILY.test(entry.family))) tiers.set(item.tier, [...(tiers.get(item.tier) ?? []), item]);
      for (const group of tiers.values()) {
        const counts = new Map<number, number>();
        for (const item of group) counts.set(item.fill, (counts.get(item.fill) ?? 0) + 1);
        if (counts.size < 2) continue;
        // Kiểu FILL của số đông là chuẩn; hoà số thì lấy kiểu của icon đầu tiên.
        const first = group[0]?.fill ?? 0;
        const expected = [...counts].reduce((best, entry) => (entry[1] > best[1] || (entry[1] === best[1] && entry[0] === first) ? entry : best))[0];
        for (const item of group.filter((entry) => entry.fill !== expected)) {
          findings.push({
            ...at(item),
            measured: { FILL: item.fill, expected: expected },
            expected: 'icon cùng tầng dùng cùng một kiểu FILL',
            message: `Icon <${item.selector}> có FILL ${item.fill}, còn các icon cùng tầng dùng FILL ${expected}.`,
            fix: `Đặt FILL ${expected} qua class icon cho mọi icon cùng hàng, thanh hoặc danh sách.`,
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'C-STYLE-05',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const findings: RawFinding[] = [];
      for (const probe of await styleProbes(page, ctx)) {
        if (probe.motion.length > 0) {
          findings.push({
            ...at(probe),
            measured: { element: label(probe), ...Object.fromEntries(probe.motion.map(({ property, value }) => [property, value])) },
            expected: 'không transform, animation ở trạng thái tĩnh',
            message: `${label(probe)} dùng ${probe.motion.map(({ property, value }) => `${property}: ${value}`).join(', ')}.`,
            fix: 'Bỏ transform và animation. Đặt vị trí bằng flex, gap, padding hoặc position: absolute trong cha position: relative.',
          });
        }
        if (probe.pseudo && probe.generatedVisible) {
          findings.push({
            ...at(probe),
            measured: { element: label(probe), content: probe.generatedContent },
            expected: 'không có ::before, ::after hiển thị nội dung',
            message: `${label(probe)} sinh nội dung hiển thị (content: ${probe.generatedContent}).`,
            fix: 'Thay bằng một phần tử thật trong HTML để thành layer, có data-node nếu là khối chính.',
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'C-STYLE-06',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const accent = await accentColors(page, ctx);
      if (accent.length === 0) return [];
      const { matched, total } = (await hiddenTextShot(page, ctx)).countNear(accent, ACCENT_TOLERANCE);
      const share = matched / total;
      if (share <= ACCENT_MAX_SHARE) return [];
      const percent = Math.round(share * 1000) / 10;
      return [
        {
          rect: ctx.frameRect,
          measured: { percent, accent: accent.map(rgbHex) },
          expected: `diện tích màu nhấn ≤ ${ACCENT_MAX_SHARE * 100}% frame`,
          message: `Màu nhấn chiếm ${percent}% diện tích frame, vượt ${ACCENT_MAX_SHARE * 100}%.`,
          fix: 'Chỉ dùng màu nhấn cho hành động chính và điểm nhấn nhỏ; nền rộng dùng bg.surface hoặc bg.subtle. Màn chúc mừng, paywall thì miễn trừ có lý do.',
        },
      ];
    },
  },
];
