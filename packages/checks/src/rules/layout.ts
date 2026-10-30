import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { FrameId, FrameNodesSchema, type FrameNodes } from '@studio/contract';
import type { Page } from 'playwright';
import { collectNodeRects, nodeIdOf, roundRect } from '../dom.js';
import { contains, intersection, overlaps } from '../geometry.js';
import type { CheckContext, CheckRule, RawFinding, Rect } from '../types.js';
import { locate, tapProbes, type Located } from './probes.js';

/** Lề trái/phải của frame (docs/05 C-LAYOUT-05); `brief.md` chưa có chỗ khai báo nên dùng giá trị mặc định. */
const FRAME_MARGIN = 20;
/** Khoảng trống dọc lớn nhất không cần `data-intentional-space`. */
const MAX_VERTICAL_GAP = 48;
/** Sai số vị trí cho phép giữa hai frame liền nhau (C-LAYOUT-07). */
const TITLE_TOLERANCE = 1;
/** Khối rộng từ chừng này chiều rộng frame mới tính là khối nội dung cần đúng lề. */
const WIDE_SHARE = 0.5;
/** Khối cách mép frame dưới chừng này px thì coi là nằm ở vùng lề. */
const MARGIN_ZONE = 60;

const at = (located: Located) => ({ ...(located.node ? { node: located.node } : {}), rect: located.rect });

interface LayoutProbe extends Located {
  /** Vị trí trong danh sách (thứ tự tài liệu). */
  index: number;
  /** Chỉ số của tổ tiên gần nhất cũng có trong danh sách. */
  parent: number | null;
  box: Rect;
  /** Hộp nhìn thấy sau khi tổ tiên có overflow khác visible cắt (không kể frame); `null` khi bị cắt hết. */
  visible: Rect | null;
  /** Hộp từng dòng chữ của chính phần tử, đã cắt như `visible`. */
  textBoxes: Rect[];
  isFrame: boolean;
  inScroll: boolean;
  /** Thuộc status bar, thanh cử chỉ hoặc home indicator. */
  system: boolean;
  isIcon: boolean;
  isControl: boolean;
  isImage: boolean;
  /** Có nền, ảnh nền, viền hoặc bóng riêng khác nền của frame. */
  isSurface: boolean;
  intentionalSpace: boolean;
  role: string | null;
}

/** Đo bố cục của mọi phần tử nhìn thấy trong một lần, để các luật C-LAYOUT dùng chung. */
function layoutProbes(page: Page, ctx: CheckContext): Promise<LayoutProbe[]> {
  return ctx.memo('probe:layout', async () => {
    const raw = await page.evaluate(() => {
      type R = { x: number; y: number; width: number; height: number };
      type Edges = { l: number; t: number; r: number; b: number };
      const box = (rect: DOMRectReadOnly): R => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
      const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      const isClear = (color: string) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';
      const NONE: Edges = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
      const clipTo = (edges: Edges, rect: DOMRectReadOnly): Edges => ({ l: Math.max(edges.l, rect.left), t: Math.max(edges.t, rect.top), r: Math.min(edges.r, rect.right), b: Math.min(edges.b, rect.bottom) });
      const cut = (rect: R, edges: Edges): R | null => {
        const l = Math.max(rect.x, edges.l);
        const t = Math.max(rect.y, edges.t);
        const r = Math.min(rect.x + rect.width, edges.r);
        const b = Math.min(rect.y + rect.height, edges.b);
        return r - l > 0 && b - t > 0 ? { x: l, y: t, width: r - l, height: b - t } : null;
      };

      const frame = document.querySelector('.frame, [data-role="Frame"]');
      const frameBackground = frame ? getComputedStyle(frame).backgroundColor : 'rgba(0, 0, 0, 0)';
      // Vùng nhìn thấy của con một phần tử: giao các hộp của tổ tiên có overflow khác visible. Frame không cắt con của nó.
      const childClips = new Map<Element, Edges>();
      const childClip = (element: Element): Edges => {
        let value = childClips.get(element);
        if (!value) {
          if (element === frame || element === document.body || element === document.documentElement || !element.parentElement) {
            value = NONE;
          } else {
            const base = childClip(element.parentElement);
            const style = getComputedStyle(element);
            value = style.overflowX !== 'visible' || style.overflowY !== 'visible' ? clipTo(base, element.getBoundingClientRect()) : base;
          }
          childClips.set(element, value);
        }
        return value;
      };

      const indexes = new Map<Element, number>();
      const result = [];
      for (const element of document.body.querySelectorAll('*')) {
        if (element.closest('script, style, noscript, template') || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const style = getComputedStyle(element);
        const rect = box(element.getBoundingClientRect());
        const parentClip = element.parentElement ? childClip(element.parentElement) : NONE;
        const ownClip = childClip(element);
        const textBoxes: R[] = [];
        if (!element.matches('.icon') && !element.closest('.icon')) {
          for (const child of element.childNodes) {
            if (child.nodeType !== Node.TEXT_NODE || !(child.textContent ?? '').trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(child);
            for (const line of range.getClientRects()) {
              const visible = line.width >= 1 && line.height >= 1 ? cut(box(line), ownClip) : null;
              if (visible) textBoxes.push(visible);
            }
          }
        }
        const sides = ['top', 'right', 'bottom', 'left'].some((side) => {
          const kind = style.getPropertyValue(`border-${side}-style`);
          return Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 && kind !== 'none' && kind !== 'hidden';
        });
        let parent: number | null = null;
        for (let current = element.parentElement; current && parent === null; current = current.parentElement) parent = indexes.get(current) ?? null;
        const owner = element.closest('[data-node]') ?? element;
        indexes.set(element, result.length);
        result.push({
          located: { node: owner.getAttribute('data-node'), rect: box(owner.getBoundingClientRect()), selector: describe(element) },
          index: result.length,
          parent,
          box: rect,
          visible: cut(rect, parentClip),
          textBoxes,
          isFrame: element === frame,
          inScroll: element.closest('.scroll') !== null,
          system: element.closest('.c-status-bar, .c-gesture-bar, .c-home-indicator, [data-role="System/StatusBar"], [data-role="System/GestureBar"], [data-role="System/HomeIndicator"]') !== null,
          isIcon: element.matches('.icon'),
          isControl: element.matches('button, a, input, select, textarea, [role="button"], [data-nav]') && style.display !== 'inline',
          isImage: element.matches('img, video, canvas, svg'),
          isSurface: (!isClear(style.backgroundColor) && style.backgroundColor !== frameBackground) || style.backgroundImage !== 'none' || sides || style.boxShadow !== 'none',
          intentionalSpace: element.hasAttribute('data-intentional-space'),
          role: element.getAttribute('data-role'),
        });
      }
      return result;
    });
    return raw.map(({ located, box, visible, textBoxes, ...probe }) => ({
      ...probe,
      ...locate(located),
      box: roundRect(box),
      visible: visible && roundRect(visible),
      textBoxes: textBoxes.map(roundRect),
    }));
  });
}

const sides = (rect: Rect) => ({ left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height });

/** Mọi hộp nội dung của phần tử, mỗi hộp là một dải để xét khoảng trống: từng dòng chữ cùng hộp của icon, control, ảnh, khối nền. */
const contentBoxes = (probe: LayoutProbe): Rect[] => [...probe.textBoxes, ...(probe.visible && (probe.isIcon || probe.isControl || probe.isImage || probe.isSurface) ? [probe.visible] : [])];

const overflowFinding = (probe: LayoutProbe, rect: Rect, ctx: CheckContext): RawFinding | undefined => {
  const frame = sides(ctx.frameRect);
  const edge = sides(rect);
  const over = {
    left: Math.round((frame.left - edge.left) * 100) / 100,
    top: Math.round((frame.top - edge.top) * 100) / 100,
    right: Math.round((edge.right - frame.right) * 100) / 100,
    bottom: Math.round((edge.bottom - frame.bottom) * 100) / 100,
  };
  const exceeded = Object.entries(over).filter(([, value]) => value > 0.5);
  if (exceeded.length === 0) return undefined;
  return {
    ...at(probe),
    measured: { element: probe.selector, ...Object.fromEntries(exceeded) },
    expected: 'phần tử nằm trong frame, trừ trong vùng .scroll',
    message: `<${probe.selector}> tràn ra ngoài frame (${exceeded.map(([side, value]) => `${side} ${value}px`).join(', ')}).`,
    fix: 'Thu nhỏ hoặc dời phần tử vào trong frame; nội dung dài hơn frame thì đặt trong vùng .scroll.',
  };
};

interface SavedNodes {
  version: string;
  nodes: FrameNodes['nodes'];
}

/** Bản đồ node đã lưu mới nhất của frame ở theme đang chạy (`.studio/nodes/<frame>/<phiên bản>/<theme>.json`); chưa có thì `undefined`. */
async function savedNodes(projectDir: string, frame: string, theme: string): Promise<SavedNodes | undefined> {
  const dir = join(projectDir, '.studio', 'nodes', frame);
  const versions = await readdir(dir).catch(() => [] as string[]);
  let newest: { version: string; file: string; time: number } | undefined;
  for (const version of versions) {
    const file = join(dir, version, `${theme}.json`);
    const info = await stat(file).catch(() => undefined);
    if (info && (!newest || info.mtimeMs > newest.time)) newest = { version, file, time: info.mtimeMs };
  }
  if (!newest) return undefined;
  try {
    const parsed = FrameNodesSchema.safeParse(JSON.parse(await readFile(newest.file, 'utf8')));
    return parsed.success ? { version: newest.version, nodes: parsed.data.nodes } : undefined;
  } catch {
    return undefined;
  }
}

export const layoutRules: CheckRule[] = [
  {
    id: 'C-LAYOUT-01',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const findings: RawFinding[] = [];
      const flagged = new Set<number>();
      for (const probe of await layoutProbes(page, ctx)) {
        if (probe.isFrame || probe.inScroll || !probe.visible) continue;
        // Con của phần tử đã tràn thì không báo lại.
        if (probe.parent !== null && flagged.has(probe.parent)) {
          flagged.add(probe.index);
          continue;
        }
        const finding = overflowFinding(probe, probe.visible, ctx);
        if (!finding) continue;
        flagged.add(probe.index);
        findings.push(finding);
      }
      return findings;
    },
  },
  {
    id: 'C-LAYOUT-02',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      const { height, statusBar, bottom } = ctx.deviceSpec;
      const findings: RawFinding[] = [];
      for (const probe of await layoutProbes(page, ctx)) {
        if (probe.system || (probe.textBoxes.length === 0 && !probe.isIcon && !probe.isControl)) continue;
        const boxes = [...probe.textBoxes, ...(probe.visible && (probe.isIcon || probe.isControl) ? [probe.visible] : [])];
        const under = boxes.flatMap((rect) => {
          const { top, bottom: end } = sides(rect);
          if (Math.min(end, statusBar) - Math.max(top, 0) > 1) return [{ band: 'status bar', rect, depth: Math.round((Math.min(end, statusBar) - top) * 100) / 100 }];
          if (bottom > 0 && Math.min(end, height) - Math.max(top, height - bottom) > 1) return [{ band: 'thanh cử chỉ', rect, depth: Math.round((end - (height - bottom)) * 100) / 100 }];
          return [];
        });
        const first = under[0];
        if (!first) continue;
        findings.push({
          ...at(probe),
          measured: { element: probe.selector, band: first.band, overlap: first.depth, y: first.rect.y, bottom: Math.round((first.rect.y + first.rect.height) * 100) / 100 },
          expected: `nội dung nằm giữa status bar (${statusBar}) và thanh cử chỉ (${bottom}) của thiết bị`,
          message: `<${probe.selector}> nằm đè lên ${first.band} ${first.depth}px.`,
          fix: `Đặt nội dung trong vùng giữa y = ${statusBar} và y = ${height - bottom}; chừa chỗ cho status bar và thanh cử chỉ.`,
        });
      }
      return findings;
    },
  },
  {
    id: 'C-LAYOUT-03',
    severity: 'block',
    colorDependent: false,
    async run(page, ctx) {
      // Only the visible part of a target can be tapped: content scrolled under a bar outside `.scroll` is not an overlap.
      const taps = (await tapProbes(page, ctx)).map((tap) => ({ ...tap, visible: tap.clip && intersection(tap.box, tap.clip) }));
      const findings: RawFinding[] = [];
      for (const [index, a] of taps.entries()) {
        for (const b of taps.slice(index + 1)) {
          // Ô bấm lồng trong ô bấm khác là cấu trúc bình thường, không phải chồng lấn.
          if (!a.visible || !b.visible || !overlaps(a.visible, b.visible) || contains(a.box, b.box) || contains(b.box, a.box)) continue;
          findings.push({
            ...at(a),
            measured: { with: b.node ?? b.selector, rect: { ...b.box } },
            expected: 'hai ô bấm không chồng lên nhau',
            message: `Ô bấm <${a.selector}> chồng lên <${b.selector}>${b.node ? ` (${b.node})` : ''}.`,
            fix: 'Tách hai ô bấm bằng gap hoặc đặt lại vị trí để hộp của chúng không giao nhau.',
          });
        }
      }
      return findings;
    },
  },
  {
    id: 'C-LAYOUT-04',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const probes = await layoutProbes(page, ctx);
      const content = probes
        .filter((probe) => !probe.system && !probe.isFrame)
        .flatMap((probe) => contentBoxes(probe).map((rect) => ({ probe, rect })))
        .sort((a, b) => a.rect.y - b.rect.y);
      const intentional = probes.filter((probe) => probe.intentionalSpace && probe.visible);
      const findings: RawFinding[] = [];
      let reach = content[0] ? content[0].rect.y + content[0].rect.height : 0;
      for (const { probe, rect } of content.slice(1)) {
        const gap = Math.round((rect.y - reach) * 100) / 100;
        if (gap > MAX_VERTICAL_GAP + 0.5) {
          // Khoảng trống có chủ đích: phần tử khai `data-intentional-space` phủ hoặc chạm vào đoạn trống.
          const excused = intentional.some((mark) => mark.visible && Math.min(mark.visible.y + mark.visible.height, rect.y + 0.5) - Math.max(mark.visible.y, reach - 0.5) > 0);
          if (!excused) {
            findings.push({
              ...at(probe),
              rect: roundRect({ x: 0, y: reach, width: ctx.frameRect.width, height: gap }),
              measured: { gap, from: Math.round(reach * 100) / 100, to: rect.y },
              expected: `khoảng trống dọc ≤ ${MAX_VERTICAL_GAP}, hoặc có data-intentional-space`,
              message: `Có khoảng trống dọc ${gap}px phía trên <${probe.selector}>${probe.node ? ` (${probe.node})` : ''}, lớn hơn ${MAX_VERTICAL_GAP}px.`,
              fix: 'Thu khoảng cách, thêm nội dung, hoặc khai data-intentional-space="lý do" trên phần tử tạo khoảng trống (ví dụ khối ghim đáy).',
            });
          }
        }
        reach = Math.max(reach, rect.y + rect.height);
      }
      return findings;
    },
  },
  {
    id: 'C-LAYOUT-05',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const { width } = ctx.frameRect;
      const probes = await layoutProbes(page, ctx);
      const blocks = new Set(
        probes.filter((probe) => !probe.system && !probe.isFrame && probe.visible && (probe.textBoxes.length > 0 || probe.isControl || probe.isImage || probe.isSurface)).map((probe) => probe.index),
      );
      const findings: RawFinding[] = [];
      for (const probe of probes) {
        const rect = probe.visible;
        if (!blocks.has(probe.index) || !rect || rect.width < width * WIDE_SHARE) continue;
        // Chỉ xét khối ngoài cùng: chữ trong thẻ thì lề do thẻ quyết định.
        let outer = true;
        for (let ancestor = probe.parent; ancestor !== null && outer; ancestor = probes[ancestor]?.parent ?? null) outer = !blocks.has(ancestor);
        if (!outer) continue;
        const { left, right } = sides(rect);
        const fullBleed = left <= 0.5 && right >= width - 0.5;
        const leftOff = left < MARGIN_ZONE && Math.abs(left - FRAME_MARGIN) > 1;
        const rightOff = width - right < MARGIN_ZONE && Math.abs(width - right - FRAME_MARGIN) > 1;
        if (fullBleed || (!leftOff && !rightOff)) continue;
        findings.push({
          ...at(probe),
          rect,
          measured: { left: Math.round(left * 100) / 100, right: Math.round((width - right) * 100) / 100 },
          expected: `lề trái và phải ${FRAME_MARGIN}`,
          message: `<${probe.selector}> có lề trái ${Math.round(left * 100) / 100}, lề phải ${Math.round((width - right) * 100) / 100}; lề chuẩn là ${FRAME_MARGIN}.`,
          fix: `Dùng padding ngang var(--space-${FRAME_MARGIN}) ở khối cha (class c-page) thay vì tự đặt lề cho từng phần tử.`,
        });
      }
      return findings;
    },
  },
  {
    id: 'C-LAYOUT-06',
    severity: 'hint',
    colorDependent: false,
    async run(page, ctx) {
      const half = ctx.frameRect.height / 2;
      return (await layoutProbes(page, ctx))
        .filter((probe) => probe.visible && (probe.role === 'Button/Primary' || probe.role?.startsWith('Button/Primary/')) && probe.box.y + probe.box.height / 2 < half)
        .map((probe): RawFinding => ({
          ...at(probe),
          rect: probe.box,
          measured: { centerY: Math.round((probe.box.y + probe.box.height / 2) * 100) / 100, half },
          expected: 'hành động chính nằm ở nửa dưới màn',
          message: `Hành động chính <${probe.selector}> nằm ở nửa trên màn (tâm y = ${Math.round((probe.box.y + probe.box.height / 2) * 100) / 100}, nửa màn = ${half}).`,
          fix: 'Đặt nút chính vào vùng đáy (c-bottom-actions) để ngón cái với tới.',
        }));
    },
  },
  {
    id: 'C-LAYOUT-07',
    severity: 'should',
    colorDependent: false,
    async run(page, ctx) {
      const found = await page.evaluate(() => {
        const title = document.querySelector('h1[data-node]') ?? document.querySelector('[data-node$=".title"]');
        return {
          title: title?.getAttribute('data-node') ?? null,
          targets: Array.from(new Set(Array.from(document.querySelectorAll('[data-nav]'), (element) => element.getAttribute('data-nav') ?? ''))),
        };
      });
      const titleId = nodeIdOf(found.title);
      if (!titleId) return [];
      const ours = (await ctx.memo('node-rects', () => collectNodeRects(page))).get(titleId);
      if (!ours) return [];
      const suffix = titleId.slice(titleId.indexOf('.') + 1);
      const findings: RawFinding[] = [];
      for (const target of found.targets) {
        if (target === 'back' || target === ctx.frame || !FrameId.safeParse(target).success) continue;
        const saved = await savedNodes(ctx.projectDir, target, ctx.theme);
        const theirs = saved?.nodes[`${target.split('@')[0]}.${suffix}`]?.rect;
        if (!saved || !theirs) continue;
        const dx = Math.round((ours.x - theirs.x) * 100) / 100;
        const dy = Math.round((ours.y - theirs.y) * 100) / 100;
        if (Math.abs(dx) <= TITLE_TOLERANCE && Math.abs(dy) <= TITLE_TOLERANCE) continue;
        findings.push({
          node: titleId,
          rect: ours,
          measured: { frame: target, version: saved.version, dx, dy, ours: { x: ours.x, y: ours.y }, theirs: { x: theirs.x, y: theirs.y } },
          expected: `tiêu đề cùng vị trí với frame liền ${target} (lệch ≤ ${TITLE_TOLERANCE}px)`,
          message: `Tiêu đề ${titleId} lệch (${dx}, ${dy}) so với tiêu đề của ${target}, vượt ${TITLE_TOLERANCE}px.`,
          fix: `Đặt tiêu đề ở cùng vị trí với ${target}: dùng cùng cấu trúc thanh trên và padding.`,
        });
      }
      return findings;
    },
  },
];
