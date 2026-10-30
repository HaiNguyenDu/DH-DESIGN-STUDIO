import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { createAnchor, normalizeText, resolveAnchor, TEXT_QUOTE_MAX } from './anchor.js';
import type { AnchorLookup, AnchorRect } from './anchor.js';
import { CommentAnchorSchema } from './comment.js';

interface SampleNode {
  rect: AnchorRect;
  text: string;
}

/** Frame mẫu: mỗi phần tử có `data-node`, hộp và chữ. */
type Layout = Record<string, SampleNode>;

const lookupOf = (layout: Layout, { keepNodes = true }: { keepNodes?: boolean } = {}): AnchorLookup => ({
  byNode: (node) => (keepNodes ? (layout[node]?.rect ?? null) : null),
  byText: (quote) => Object.values(layout).find((entry) => normalizeText(entry.text).includes(quote))?.rect ?? null,
});

const before: Layout = {
  'S07.title': { rect: { x: 16, y: 80, width: 300, height: 32 }, text: 'Câu 12' },
  'S07.next': { rect: { x: 16, y: 800, width: 328, height: 56 }, text: '  Câu\n tiếp  ' },
};

describe('AC19: createAnchor', () => {
  const target = { node: 'S07.next', rect: before['S07.next']!.rect, text: before['S07.next']!.text };

  it('offset là tỉ lệ trong hộp, framePoint giữ nguyên, textQuote đã gộp khoảng trắng', () => {
    const anchor = createAnchor(target, { x: 16 + 328 * 0.25, y: 800 + 56 * 0.5 });
    expect(anchor).toEqual({ node: 'S07.next', offset: { x: 0.25, y: 0.5 }, framePoint: { x: 98, y: 828 }, textQuote: 'Câu tiếp' });
    expect(CommentAnchorSchema.safeParse(anchor).success).toBe(true);
  });

  it('điểm ngoài hộp thì offset kẹp [0,1]', () => {
    expect(createAnchor(target, { x: 0, y: 2000 }).offset).toEqual({ x: 0, y: 1 });
    expect(createAnchor(target, { x: 999, y: 0 }).offset).toEqual({ x: 1, y: 0 });
  });

  it('hộp rỗng thì offset 0, không NaN', () => {
    expect(createAnchor({ ...target, rect: { x: 5, y: 5, width: 0, height: 0 } }, { x: 9, y: 9 }).offset).toEqual({ x: 0, y: 0 });
  });

  it('textQuote cắt ở 80 ký tự, bỏ hẳn khoá khi chữ rỗng', () => {
    expect(createAnchor({ ...target, text: 'a '.repeat(100) }, { x: 0, y: 0 }).textQuote).toHaveLength(TEXT_QUOTE_MAX);
    const empty = createAnchor({ ...target, text: ' \n\t ' }, { x: 0, y: 0 });
    expect('textQuote' in empty).toBe(false);
    expect(CommentAnchorSchema.safeParse(empty).success).toBe(true);
  });
});

describe('AC19: resolveAnchor', () => {
  const anchor = createAnchor(
    { node: 'S07.next', rect: before['S07.next']!.rect, text: before['S07.next']!.text },
    { x: 16 + 328 * 0.5, y: 800 + 56 * 0.25 },
  );

  it('không đổi gì thì điểm trùng framePoint, via node', () => {
    expect(resolveAnchor(anchor, lookupOf(before))).toEqual({ point: anchor.framePoint, via: 'node', changed: false });
  });

  it('(a) đổi layout, phần tử dịch chỗ và đổi cỡ thì điểm đi theo node', () => {
    const after: Layout = { ...before, 'S07.next': { ...before['S07.next']!, rect: { x: 20, y: 600, width: 200, height: 40 } } };
    expect(resolveAnchor(anchor, lookupOf(after))).toEqual({ point: { x: 120, y: 610 }, via: 'node', changed: false });
  });

  it('(b) xoá data-node mà chữ còn thì theo textQuote', () => {
    const after: Layout = { 'S07.cta': { ...before['S07.next']!, rect: { x: 20, y: 600, width: 200, height: 40 } } };
    expect(resolveAnchor(anchor, lookupOf(after))).toEqual({ point: { x: 120, y: 610 }, via: 'text', changed: false });
  });

  it('(c) xoá cả node lẫn chữ thì ở framePoint và changed = true', () => {
    const after: Layout = { 'S07.title': before['S07.title']! };
    expect(resolveAnchor(anchor, lookupOf(after))).toEqual({ point: anchor.framePoint, via: 'point', changed: true });
  });

  it('không có textQuote thì không tra theo chữ', () => {
    const bare = { node: anchor.node, offset: anchor.offset, framePoint: anchor.framePoint };
    let asked = false;
    const lookup: AnchorLookup = { byNode: () => null, byText: () => ((asked = true), null) };
    expect(resolveAnchor(bare, lookup).via).toBe('point');
    expect(asked).toBe(false);
  });
});

describe('AC19: anchor.ts không phụ thuộc zod và DOM', () => {
  it('không import gì', async () => {
    const source = await readFile(new URL('./anchor.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/^\s*import\b/m);
    expect(source).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });
});
