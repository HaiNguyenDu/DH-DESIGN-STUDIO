import type { NodeInfo } from '@studio/contract/runtime-messages';
import { vi } from '../i18n/vi.js';
import { formatPx } from './measure.js';

/** Một màu: hex đã chuẩn hoá và tên biến token của theme đang xem (`undefined` là màu viết cứng). */
export interface ColorValue {
  hex: string;
  token: string | undefined;
}

/** Dữ liệu hiển thị của panel Inspect, đã đổi sang chuỗi người đọc (giá trị chép vào clipboard chính là chuỗi này). */
export interface NodeView {
  node: string;
  role: string | undefined;
  nav: string | undefined;
  layout: {
    width: string;
    height: string;
    x: string;
    y: string;
    padding: { top: string; right: string; bottom: string; left: string };
    gap: string | undefined;
    /** `undefined` khi phần tử không phải flex. */
    flex: { direction: string; align: string } | undefined;
  };
  style: {
    fill: ColorValue | undefined;
    border: { color: ColorValue; width: string } | undefined;
    radius: string | undefined;
    shadow: string | undefined;
  };
  /** `undefined` khi phần tử không có chữ. */
  text: {
    font: string;
    size: string;
    weight: string;
    lineHeight: string;
    letterSpacing: string;
    color: ColorValue | undefined;
    /** Màu chữ ở dạng `#RRGGBB` hoặc `#RRGGBBAA`, dùng cho tính tương phản. */
    colorHex: string | undefined;
    /** Cỡ chữ và độ đậm đủ lớn để tính là chữ lớn theo WCAG (từ 24 px, hoặc từ 18.66 px khi đậm). */
    large: boolean;
  } | undefined;
}

/** `16px` thành `16`; giá trị không phải px (`normal`, `auto`) trả `undefined`. */
const px = (value: string | undefined): string | undefined => {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec((value ?? '').trim());
  return match ? formatPx(Number(match[1])) : undefined;
};

const FLEX_DIRECTION: Record<string, string> = { row: vi.inspect.dirRow, column: vi.inspect.dirColumn, 'row-reverse': vi.inspect.dirRowReverse, 'column-reverse': vi.inspect.dirColumnReverse };
const ALIGN: Record<string, string> = {
  center: vi.inspect.alignCenter,
  'flex-start': vi.inspect.alignStart,
  start: vi.inspect.alignStart,
  'flex-end': vi.inspect.alignEnd,
  end: vi.inspect.alignEnd,
  stretch: vi.inspect.alignStretch,
  normal: vi.inspect.alignStretch,
  baseline: vi.inspect.alignBaseline,
  'space-between': vi.inspect.alignBetween,
  'space-around': vi.inspect.alignAround,
  'space-evenly': vi.inspect.alignEvenly,
};

const isTransparent = (hex: string) => /^#[0-9A-F]{6}00$/i.test(hex);

/** Runtime đã chuẩn hoá màu về hex và tra tên token theo theme đang xem, nên hàm này chỉ định dạng lại. */
export function describeNode(info: NodeInfo): NodeView {
  const { values, tokens } = info.style;
  const value = (prop: string) => values[prop];
  const color = (prop: string): ColorValue | undefined => {
    const hex = value(prop);
    return hex && !isTransparent(hex) ? { hex, token: tokens[prop] } : undefined;
  };

  const display = value('display') ?? '';
  const flex = /flex/.test(display)
    ? {
        direction: FLEX_DIRECTION[value('flex-direction') ?? 'row'] ?? (value('flex-direction') as string),
        // `justify-content: normal` xếp từ đầu; `align-items: normal` giãn (ALIGN.normal).
        align: [value('justify-content') === 'normal' ? 'start' : value('justify-content'), value('align-items')].map((item) => ALIGN[item ?? ''] ?? item ?? '').join(', '),
      }
    : undefined;

  const borderWidth = px(value('border-top-width'));
  const borderVisible = borderWidth !== undefined && borderWidth !== '0' && value('border-top-style') !== 'none';
  const borderColor = color('border-top-color');
  const radius = (value('border-radius') ?? '').split(/\s+/).map((part) => px(part) ?? part).filter(Boolean);
  const shadow = value('box-shadow');
  const size = px(value('font-size'));
  const weight = value('font-weight') ?? '';
  const fontSize = Number(size);
  const letterSpacing = value('letter-spacing') ?? '';

  return {
    node: info.node,
    role: info.role,
    nav: info.nav,
    layout: {
      width: formatPx(info.rect.width),
      height: formatPx(info.rect.height),
      x: formatPx(info.rect.x),
      y: formatPx(info.rect.y),
      padding: {
        top: px(value('padding-top')) ?? '0',
        right: px(value('padding-right')) ?? '0',
        bottom: px(value('padding-bottom')) ?? '0',
        left: px(value('padding-left')) ?? '0',
      },
      gap: px((value('gap') ?? '').split(/\s+/)[0]),
      flex,
    },
    style: {
      fill: color('background-color'),
      border: borderVisible && borderColor && borderWidth ? { color: borderColor, width: `${borderWidth} px` } : undefined,
      radius: radius.length > 0 && !radius.every((part) => part === '0') ? (radius.every((part) => part === radius[0]) ? radius[0] : radius.join(' ')) : undefined,
      shadow: shadow && shadow !== 'none' ? shadow : undefined,
    },
    text: info.text
      ? {
          font: (value('font-family') ?? '').split(',')[0]?.trim().replace(/^["']|["']$/g, '') ?? '',
          size: size ?? (value('font-size') ?? ''),
          weight,
          lineHeight: px(value('line-height')) ?? (value('line-height') ?? ''),
          letterSpacing: letterSpacing === 'normal' ? '0' : (px(letterSpacing) ?? letterSpacing),
          color: color('color'),
          colorHex: value('color'),
          large: fontSize >= 24 || (fontSize >= 18.66 && Number(weight) >= 700),
        }
      : undefined,
  };
}
