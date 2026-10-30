import { FrameNodesSchema, NODE_TEXT_MAX, NodeId, type FrameNodes } from '@studio/contract';
import type { Page } from 'playwright';

type RawNode = { id: string; rect: { x: number; y: number; width: number; height: number }; text: string };

/** Thu hộp (toạ độ frame) và chữ của mọi `data-node` trong page. Id đầu tiên thắng; id sai dạng bị bỏ qua. */
export async function collectNodes(page: Page, ref: Pick<FrameNodes, 'frame' | 'version' | 'theme'>): Promise<FrameNodes> {
  const raw = await page.evaluate((limit): RawNode[] =>
    Array.from(document.querySelectorAll('[data-node]'), (element) => {
      const box = element.getBoundingClientRect();
      const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
      return {
        id: element.getAttribute('data-node') ?? '',
        rect: { x: box.x, y: box.y, width: box.width, height: box.height },
        text: text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, ''),
      };
    }),
    NODE_TEXT_MAX,
  );
  const nodes: FrameNodes['nodes'] = {};
  for (const { id, rect, text } of raw) {
    if (!NodeId.safeParse(id).success || id in nodes) continue;
    nodes[id] = { rect, text };
  }
  return FrameNodesSchema.parse({ schemaVersion: 1, ...ref, nodes });
}
