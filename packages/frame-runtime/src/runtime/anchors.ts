import { normalizeText, TEXT_QUOTE_MAX } from '@studio/contract/anchor';
import type { AnchorRect } from '@studio/contract/anchor';
import type { AnchorLookupResult, AnchorQuery } from '@studio/contract/runtime-messages';

const rectOf = (element: Element | undefined): AnchorRect | null => {
  if (!element) return null;
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

/**
 * Tra hộp theo `node` và theo `textQuote` cho từng anchor; app ghép hai hộp vào `resolveAnchor`.
 * Id trùng lấy phần tử đầu; `textQuote` khớp phần tử đầu có chữ (gộp khoảng trắng, ≤ 80 ký tự) bằng đúng nó, như bản đồ node ở core.
 */
export function lookupAnchors(queries: AnchorQuery[]): AnchorLookupResult[] {
  const elements = Array.from(document.querySelectorAll('[data-node]'));
  const byId = new Map<string, Element>();
  for (const element of elements) {
    const id = element.getAttribute('data-node') ?? '';
    if (!byId.has(id)) byId.set(id, element);
  }
  let byQuote: Map<string, Element> | undefined;
  const quoted = (quote: string) => {
    if (!byQuote) {
      byQuote = new Map();
      for (const element of elements) {
        const text = normalizeText(element.textContent ?? '').slice(0, TEXT_QUOTE_MAX);
        if (text && !byQuote.has(text)) byQuote.set(text, element);
      }
    }
    return byQuote.get(quote);
  };
  return queries.map(({ id, node, textQuote }) => ({
    id,
    byNode: rectOf(byId.get(node)),
    byText: textQuote ? rectOf(quoted(textQuote)) : null,
  }));
}
