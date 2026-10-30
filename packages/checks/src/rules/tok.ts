import { parseComputedColor, rgbHex } from '../color.js';
import type { CheckContext, CheckRule, RawFinding } from '../types.js';
import { boxProbes, normalizeCss, textProbes, type Located } from './probes.js';

const at = (located: Located) => ({ ...(located.node ? { node: located.node } : {}), rect: located.rect });

const ICON_FONT = /material (?:symbols|icons)/i;
const NUMBER_FONT_TOKEN = /mono|num|digit|tabular/i;
/** Giá trị token và giá trị tính được chênh nhau dưới mức này (px) thì coi là bằng. */
const TOLERANCE = 0.5;

/** Màu dễ đọc: `#1F1D1A`, hoặc `#1F1D1A` kèm alpha. Dạng lạ thì giữ nguyên chuỗi. */
const describeColor = (value: string) => {
  const color = parseComputedColor(value);
  if (!color) return value;
  return color.alpha === 1 ? rgbHex(color.rgb) : `${rgbHex(color.rgb)} alpha ${Math.round(color.alpha * 1000) / 1000}`;
};

const isClear = (value: string) => parseComputedColor(value)?.alpha === 0;

/** Các giá trị px của token có tên bắt đầu bằng `prefix` (`--space-`), bỏ giá trị không phải px. */
const pxTokens = (ctx: CheckContext, prefix: string): number[] =>
  [...ctx.tokens.vars]
    .filter(([name]) => name.startsWith(prefix))
    .flatMap(([, value]) => (/^-?\d+(?:\.\d+)?px$/.test(value.trim()) ? [Number.parseFloat(value)] : []));

const onScale = (scale: readonly number[], value: number) => value === 0 || scale.some((step) => Math.abs(step - value) <= TOLERANCE);

/** Hai phần tử cùng `data-node` cùng vi phạm giống nhau thì chỉ báo một lần. */
function uniqueBy(findings: (RawFinding & { key: string })[]): RawFinding[] {
  const seen = new Set<string>();
  return findings.flatMap(({ key, ...finding }) => {
    const id = `${finding.node ?? ''}|${key}`;
    if (seen.has(id)) return [];
    seen.add(id);
    return [finding];
  });
}

/** Họ font đầu tiên trong chuỗi `font-family`, viết thường, bỏ nháy. */
const firstFamily = (stack: string) => (stack.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase();

/** Phần tử thứ `limit` + 1 (theo thứ tự xuất hiện) có giá trị mới: chỗ đặt finding khi vượt giới hạn số giá trị khác nhau. */
function firstBeyond<T>(items: readonly { value: T; at: Located }[], limit: number): { distinct: T[]; over: Located | undefined } {
  const distinct: T[] = [];
  let over: Located | undefined;
  for (const item of items) {
    if (distinct.includes(item.value)) continue;
    distinct.push(item.value);
    if (distinct.length === limit + 1) over = item.at;
  }
  return { distinct, over };
}

export const tokRules: CheckRule[] = [
  {
    id: 'C-TOK-01',
    severity: 'block',
    colorDependent: true,
    async run(page, ctx) {
      const allowed = await normalizeCss(page, 'color', [...ctx.tokens.vars.values()]);
      const findings: (RawFinding & { key: string })[] = [];
      for (const probe of await boxProbes(page, ctx)) {
        const used = [
          ...(probe.color === null ? [] : [{ property: 'màu chữ', value: probe.color }]),
          ...(probe.background === null ? [] : [{ property: 'màu nền', value: probe.background }]),
          ...probe.borders.map((value) => ({ property: 'màu viền', value })),
        ];
        for (const { property, value } of used) {
          if (isClear(value) || allowed.has(value)) continue;
          findings.push({
            ...at(probe),
            key: `${property}|${value}`,
            measured: { property, value: describeColor(value) },
            expected: `một giá trị màu trong tokens.css của theme ${ctx.theme}`,
            message: `${property[0]?.toUpperCase()}${property.slice(1)} ${describeColor(value)} của <${probe.selector}> không phải giá trị token (theme ${ctx.theme}).`,
            fix: 'Dùng var(--color-…) từ system/tokens.css thay cho màu gõ trực tiếp.',
          });
        }
      }
      return uniqueBy(findings);
    },
  },
  {
    id: 'C-TOK-02',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const scale = pxTokens(ctx, '--space-');
      const findings: (RawFinding & { key: string })[] = [];
      for (const probe of await boxProbes(page, ctx)) {
        const off: Record<string, number> = {};
        (['top', 'right', 'bottom', 'left'] as const).forEach((side, index) => {
          const value = probe.padding[index] ?? 0;
          if (!onScale(scale, value)) off[`padding-${side}`] = value;
        });
        (['row-gap', 'column-gap'] as const).forEach((name, index) => {
          const value = probe.gap[index] ?? 0;
          if (!onScale(scale, value)) off[name] = value;
        });
        if (Object.keys(off).length === 0) continue;
        findings.push({
          ...at(probe),
          key: JSON.stringify(off),
          measured: off,
          expected: `padding và gap thuộc thang space.* (${scale.join(', ')})`,
          message: `<${probe.selector}> có ${Object.entries(off).map(([name, value]) => `${name} ${value}px`).join(', ')} ngoài thang khoảng cách.`,
          fix: 'Dùng var(--space-…) gần nhất trong tokens.css.',
        });
      }
      return uniqueBy(findings);
    },
  },
  {
    id: 'C-TOK-03',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const scale = pxTokens(ctx, '--radius-');
      const findings: (RawFinding & { key: string })[] = [];
      for (const probe of await boxProbes(page, ctx)) {
        // Mỗi góc là `8px` hoặc `8px 16px` (góc elip). `50%` và đơn vị khác không thuộc thang.
        const off = [...new Set(probe.radius.flatMap((corner) => corner.split(/\s+/)).filter((part) => !/^0(?:px|%)?$/.test(part) && !(part.endsWith('px') && onScale(scale, Number.parseFloat(part)))))];
        if (off.length === 0) continue;
        findings.push({
          ...at(probe),
          key: off.join(','),
          measured: off,
          expected: `bo góc thuộc thang radius.* (${scale.join(', ')})`,
          message: `<${probe.selector}> có bo góc ${off.join(', ')} ngoài thang.`,
          fix: 'Dùng var(--radius-…) trong tokens.css; hình tròn dùng var(--radius-full).',
        });
      }
      return uniqueBy(findings);
    },
  },
  {
    id: 'C-TOK-04',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const items = (await textProbes(page, ctx)).filter((probe) => probe.kind === 'text' && !probe.inStatusBar).map((probe) => ({ value: probe.fontSize, at: probe as Located }));
      const { distinct, over } = firstBeyond(items, 4);
      if (!over) return [];
      return [
        {
          ...at(over),
          measured: distinct,
          expected: 'tối đa 4 cỡ chữ mỗi frame (không tính status bar)',
          message: `Frame dùng ${distinct.length} cỡ chữ (${distinct.join(', ')}), chỉ nên có tối đa 4.`,
          fix: 'Gộp bớt cỡ chữ về các class t-* của hệ thống.',
        },
      ];
    },
  },
  {
    id: 'C-TOK-05',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const items = (await textProbes(page, ctx)).filter((probe) => probe.kind === 'text').map((probe) => ({ value: probe.fontWeight, at: probe as Located }));
      const { distinct, over } = firstBeyond(items, 3);
      if (!over) return [];
      return [
        {
          ...at(over),
          measured: distinct,
          expected: 'tối đa 3 độ đậm mỗi frame',
          message: `Frame dùng ${distinct.length} độ đậm (${distinct.join(', ')}), chỉ nên có tối đa 3.`,
          fix: 'Gộp bớt độ đậm về các class t-* của hệ thống.',
        },
      ];
    },
  },
  {
    id: 'C-TOK-06',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      // Font số khai báo trong tokens (type.*-mono, số…) được dùng thêm; font icon không tính là font chữ.
      const numberFonts = new Set(
        [...ctx.tokens.vars]
          .filter(([name]) => /^--type-.+-font-family$/.test(name) && NUMBER_FONT_TOKEN.test(name))
          .map(([, value]) => firstFamily(value)),
      );
      const items = (await textProbes(page, ctx))
        .filter((probe) => probe.kind === 'text' && !ICON_FONT.test(probe.fontFamily) && !numberFonts.has(firstFamily(probe.fontFamily)))
        .map((probe) => ({ value: firstFamily(probe.fontFamily), at: probe as Located }));
      const { distinct, over } = firstBeyond(items, 1);
      if (!over) return [];
      return [
        {
          ...at(over),
          measured: distinct,
          expected: 'một họ font cho chữ (cộng font icon và font số khai báo trong tokens)',
          message: `Frame dùng ${distinct.length} họ font chữ: ${distinct.join(', ')}.`,
          fix: 'Dùng font-family qua class t-* (var(--type-…-font-family)), không đặt font-family riêng.',
        },
      ];
    },
  },
  {
    id: 'C-TOK-07',
    severity: 'block',
    colorDependent: true,
    async run(page, ctx) {
      const findings: (RawFinding & { key: string })[] = [];
      for (const probe of await boxProbes(page, ctx)) {
        const color = probe.color === null ? undefined : parseComputedColor(probe.color);
        if (!color || color.alpha === 0 || color.rgb.some((channel) => channel !== 0)) continue;
        findings.push({
          ...at(probe),
          key: 'black',
          measured: { color: '#000000' },
          expected: 'chữ không dùng #000000 thuần',
          message: `Chữ của <${probe.selector}> dùng #000000 thuần.`,
          fix: 'Dùng var(--color-text-primary) hoặc màu chữ token khác.',
        });
      }
      return uniqueBy(findings);
    },
  },
  {
    id: 'C-TOK-08',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const allowed = await normalizeCss(page, 'box-shadow', [...ctx.tokens.vars].filter(([name]) => name.startsWith('--shadow-')).map(([, value]) => value));
      const findings: (RawFinding & { key: string })[] = [];
      for (const probe of await boxProbes(page, ctx)) {
        if (probe.shadow === 'none' || allowed.has(probe.shadow)) continue;
        findings.push({
          ...at(probe),
          key: probe.shadow,
          measured: probe.shadow,
          expected: 'box-shadow là token shadow.* trong tokens.css',
          message: `<${probe.selector}> có bóng "${probe.shadow}" không phải token shadow.*.`,
          fix: 'Dùng var(--shadow-card), var(--shadow-sheet) hoặc token bóng khác trong tokens.css.',
        });
      }
      return uniqueBy(findings);
    },
  },
];
