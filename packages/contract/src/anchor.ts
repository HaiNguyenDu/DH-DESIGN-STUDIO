/**
 * Logic neo comment dùng chung cho app và frame-runtime (docs/03 mục 11).
 * Không import zod, không dùng DOM: runtime bundle subpath `@studio/contract/anchor` không kéo gì thêm.
 * Mọi toạ độ ở hệ toạ độ của frame (px, gốc ở góc trên trái frame).
 */

export interface AnchorPoint {
  x: number;
  y: number;
}

export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Cùng hình dạng với `CommentAnchorSchema` (comment.ts); schemas.test.ts giữ hai bên khớp nhau. */
export interface Anchor {
  node: string;
  offset: AnchorPoint;
  framePoint: AnchorPoint;
  textQuote?: string;
}

export interface AnchorTarget {
  node: string;
  rect: AnchorRect;
  /** Chữ của node (chưa gộp khoảng trắng). */
  text: string;
}

export const TEXT_QUOTE_MAX = 80;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Gộp mọi dãy khoảng trắng thành một dấu cách, cắt hai đầu. */
export const normalizeText = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Neo vào `node` tại `framePoint`: `offset` là tỉ lệ trong hộp, kẹp [0,1]; hộp rỗng thì tỉ lệ 0. */
export function createAnchor({ node, rect, text }: AnchorTarget, framePoint: AnchorPoint): Anchor {
  const ratio = (value: number, origin: number, size: number) => (size > 0 ? clamp01((value - origin) / size) : 0);
  const anchor: Anchor = {
    node,
    offset: { x: ratio(framePoint.x, rect.x, rect.width), y: ratio(framePoint.y, rect.y, rect.height) },
    framePoint: { x: framePoint.x, y: framePoint.y },
  };
  const textQuote = normalizeText(text).slice(0, TEXT_QUOTE_MAX);
  if (textQuote) anchor.textQuote = textQuote;
  return anchor;
}

/** Tra cứu trong frame hiện tại: hộp của node có `data-node` đó, hoặc của phần tử có chữ đó; không thấy thì `null`. */
export interface AnchorLookup {
  byNode(node: string): AnchorRect | null;
  byText(textQuote: string): AnchorRect | null;
}

export interface ResolvedAnchor {
  point: AnchorPoint;
  via: 'node' | 'text' | 'point';
  /** `true` khi không còn tìm được phần tử (via = 'point'): UI báo "Phần tử đã đổi". */
  changed: boolean;
}

const pointIn = (rect: AnchorRect, offset: AnchorPoint): AnchorPoint => ({
  x: rect.x + offset.x * rect.width,
  y: rect.y + offset.y * rect.height,
});

/** Thử `node` + `offset`, rồi `textQuote`, rồi `framePoint`. */
export function resolveAnchor(anchor: Anchor, lookup: AnchorLookup): ResolvedAnchor {
  const nodeRect = lookup.byNode(anchor.node);
  if (nodeRect) return { point: pointIn(nodeRect, anchor.offset), via: 'node', changed: false };
  const textRect = anchor.textQuote ? lookup.byText(anchor.textQuote) : null;
  if (textRect) return { point: pointIn(textRect, anchor.offset), via: 'text', changed: false };
  return { point: { x: anchor.framePoint.x, y: anchor.framePoint.y }, via: 'point', changed: true };
}
