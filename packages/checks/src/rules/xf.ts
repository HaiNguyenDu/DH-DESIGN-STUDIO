import type { FrameFacts } from '@studio/contract';
import type { Page } from 'playwright';
import { nodeIdOf } from '../dom.js';
import { screenCodeOf } from '../project-data.js';
import type { ProjectRule, RawProjectFinding } from '../types.js';
import { CONTROL_ROLE } from './probes.js';

// Luật xuyên màn (docs/05 mục 1.8). Renderer đo DOM của từng frame một lần ở theme đầu (`collectFrameFacts`),
// rồi các luật ở đây so số đo giữa các frame mà không cần page.

/** Đo những gì luật xuyên màn cần trên page đã render: chữ `data-fixture`, hộp và màu `data-role`, `data-nav`, cây role. */
export async function collectFrameFacts(page: Page, ref: Pick<FrameFacts, 'frame' | 'version' | 'theme'>): Promise<FrameFacts> {
  const raw = await page.evaluate(() => {
    const visible = (element: Element) => element.checkVisibility({ visibilityProperty: true });
    const nodeOf = (element: Element) => element.closest('[data-node]')?.getAttribute('data-node') ?? null;
    const isClear = (color: string) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';
    const textOf = (element: Element) => {
      let text = '';
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let current = walker.nextNode(); current; current = walker.nextNode()) {
        if (!current.parentElement?.closest('script, style, noscript, template, .icon')) text += ` ${current.textContent ?? ''}`;
      }
      return text.replace(/\s+/g, ' ').trim();
    };
    const STATEFUL = '[aria-selected="true"], [aria-checked="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"]), :disabled, [aria-disabled="true"]';
    const INTERACTIVE = 'button, a[href], input, select, textarea, [role="button"], [data-nav]';

    const fixtures = Array.from(document.body.querySelectorAll('[data-fixture]'))
      .filter(visible)
      .map((element) => ({ key: element.getAttribute('data-fixture') ?? '', text: textOf(element), node: nodeOf(element) }));

    const roleElements = Array.from(document.body.querySelectorAll('[data-role]')).filter(visible);
    const roles = roleElements.map((element) => {
      const style = getComputedStyle(element);
      const sides = [
        [style.borderTopWidth, style.borderTopStyle, style.borderTopColor],
        [style.borderRightWidth, style.borderRightStyle, style.borderRightColor],
        [style.borderBottomWidth, style.borderBottomStyle, style.borderBottomColor],
        [style.borderLeftWidth, style.borderLeftStyle, style.borderLeftColor],
      ];
      const side = sides.find(([width, kind, color]) => Number.parseFloat(width ?? '0') > 0 && kind !== 'none' && kind !== 'hidden' && !isClear(color ?? ''));
      return {
        role: element.getAttribute('data-role') ?? '',
        node: nodeOf(element),
        height: element.getBoundingClientRect().height,
        radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map((value) => Number.parseFloat(value) || 0),
        color: style.color,
        background: isClear(style.backgroundColor) ? null : style.backgroundColor,
        border: side?.[2] ?? null,
        stateful: element.matches(STATEFUL),
      };
    });

    const navs = Array.from(document.body.querySelectorAll('[data-nav]'), (element) => element.getAttribute('data-nav') ?? '');

    // Con trực tiếp theo role: phần tử `data-role` có tổ tiên `data-role` gần nhất là cha.
    const children = new Map<Element, Element[]>();
    for (const element of roleElements) {
      const parent = element.parentElement?.closest('[data-role]');
      if (parent) children.set(parent, [...(children.get(parent) ?? []), element]);
    }
    const treeOf = (element: Element): { tree: string; size: number } => {
      const kids = (children.get(element) ?? []).map(treeOf);
      const role = element.getAttribute('data-role') ?? '';
      return kids.length === 0 ? { tree: role, size: 1 } : { tree: `${role}(${kids.map((kid) => kid.tree).join(',')})`, size: 1 + kids.reduce((sum, kid) => sum + kid.size, 0) };
    };
    // Phần tử theo thứ tự tài liệu nên khối cha luôn được đánh số trước khối con.
    const indexOf = new Map<Element, number>();
    const blocks: { tree: string; node: string | null; size: number; interactive: boolean; parent: number | null }[] = [];
    for (const element of roleElements) {
      if (!children.has(element)) continue;
      let parent: number | null = null;
      for (let current = element.parentElement?.closest('[data-role]'); current; current = current.parentElement?.closest('[data-role]')) {
        const index = indexOf.get(current);
        if (index !== undefined) {
          parent = index;
          break;
        }
      }
      indexOf.set(element, blocks.length);
      blocks.push({ ...treeOf(element), node: nodeOf(element), interactive: element.matches(INTERACTIVE) || element.querySelector(INTERACTIVE) !== null, parent });
    }
    return { fixtures, roles, navs, blocks };
  });
  const withNode = <T extends { node: string | null }>({ node, ...rest }: T): Omit<T, 'node'> & { node?: string } => {
    const id = nodeIdOf(node);
    return { ...rest, ...(id ? { node: id } : {}) };
  };
  return {
    schemaVersion: 1,
    ...ref,
    fixtures: raw.fixtures.map(withNode),
    roles: raw.roles.map((role) => ({ ...withNode(role), height: Math.round(role.height * 100) / 100 })),
    navs: raw.navs,
    blocks: raw.blocks.map(withNode),
  };
}

interface Bucket<V> {
  value: V;
  label: string;
  frames: string[];
  node?: string;
}

const unique = (values: string[]) => [...new Set(values)];

/** Gom số đo theo nhãn; nhóm gặp ở nhiều frame nhất là chuẩn (bằng nhau thì nhóm gặp trước). */
function bucketsOf<V>(items: { frame: string; node?: string; value: V }[], label: (value: V) => string): { reference: Bucket<V>; others: Bucket<V>[] } | undefined {
  const buckets = new Map<string, Bucket<V>>();
  for (const item of items) {
    const key = label(item.value);
    const bucket = buckets.get(key) ?? { value: item.value, label: key, frames: [], ...(item.node && { node: item.node }) };
    if (!bucket.frames.includes(item.frame)) bucket.frames.push(item.frame);
    buckets.set(key, bucket);
  }
  let reference: Bucket<V> | undefined;
  for (const bucket of buckets.values()) if (!reference || bucket.frames.length > reference.frames.length) reference = bucket;
  if (!reference || unique(items.map((item) => item.frame)).length < 2) return undefined;
  const chosen = reference;
  return { reference: chosen, others: [...buckets.values()].filter((bucket) => bucket !== chosen) };
}

const TOLERANCE_PX = 1;
const px = (value: number) => `${Math.round(value * 100) / 100}px`;
const isSystemRole = (role: string) => role === 'Frame' || role.startsWith('System/');

const fixtureConsistency: ProjectRule = {
  id: 'C-XF-01',
  severity: 'block',
  run: (ctx) => {
    const byKey = new Map<string, { frame: string; node?: string; value: string }[]>();
    for (const facts of ctx.facts) {
      for (const fixture of facts.fixtures) byKey.set(fixture.key, [...(byKey.get(fixture.key) ?? []), { frame: facts.frame, ...(fixture.node && { node: fixture.node }), value: fixture.text }]);
    }
    const findings: RawProjectFinding[] = [];
    for (const [key, items] of byKey) {
      const grouped = bucketsOf(items, (text) => text);
      if (!grouped) continue;
      const { reference, others } = grouped;
      for (const other of others) {
        findings.push({
          frames: unique([...other.frames, ...reference.frames]),
          ...(other.node && { node: other.node }),
          message: `${key} hiện "${other.label}" ở ${other.frames.join(', ')}, khác "${reference.label}" ở ${reference.frames.join(', ')}`,
          measured: { text: other.label, frames: other.frames },
          expected: { text: reference.label, frames: reference.frames },
        });
      }
    }
    return findings;
  },
};

interface RoleMeasure<V> {
  name: string;
  /** Chỉ so ở control: kích thước và màu chữ của khối khác phụ thuộc nội dung và chỗ đặt. */
  controlsOnly: boolean;
  read: (role: FrameFacts['roles'][number]) => V;
  label: (value: V) => string;
  /** Lệch tối đa theo px; màu phải trùng hẳn. */
  tolerance: number;
  same: (a: V, b: V) => boolean;
}

const measure = <V>(spec: RoleMeasure<V>) => spec;
const ROLE_MEASURES = [
  measure({ name: 'chiều cao', controlsOnly: true, read: (role) => role.height, label: px, tolerance: TOLERANCE_PX, same: (a, b) => Math.abs(a - b) <= TOLERANCE_PX }),
  measure({
    name: 'bo góc',
    controlsOnly: false,
    read: (role) => role.radius,
    label: (radius) => (radius.every((corner) => corner === radius[0]) ? px(radius[0] ?? 0) : radius.map(px).join(' ')),
    tolerance: TOLERANCE_PX,
    same: (a, b) => a.every((corner, index) => Math.abs(corner - (b[index] ?? 0)) <= TOLERANCE_PX),
  }),
  measure({ name: 'màu chữ', controlsOnly: true, read: (role) => role.color, label: (color) => color, tolerance: 0, same: (a, b) => a === b }),
  measure({ name: 'màu nền', controlsOnly: false, read: (role) => role.background ?? 'không có', label: (color) => color, tolerance: 0, same: (a, b) => a === b }),
  measure({ name: 'màu viền', controlsOnly: false, read: (role) => role.border ?? 'không có', label: (color) => color, tolerance: 0, same: (a, b) => a === b }),
] as RoleMeasure<unknown>[];

const roleConsistency: ProjectRule = {
  id: 'C-XF-02',
  severity: 'should',
  run: (ctx) => {
    const byRole = new Map<string, { frame: string; role: FrameFacts['roles'][number] }[]>();
    for (const facts of ctx.facts) {
      for (const role of facts.roles) {
        if (isSystemRole(role.role) || role.stateful) continue;
        byRole.set(role.role, [...(byRole.get(role.role) ?? []), { frame: facts.frame, role }]);
      }
    }
    const findings: RawProjectFinding[] = [];
    for (const [name, entries] of byRole) {
      for (const spec of ROLE_MEASURES) {
        if (spec.controlsOnly && !CONTROL_ROLE.test(name)) continue;
        const grouped = bucketsOf(
          entries.map(({ frame, role }) => ({ frame, ...(role.node && { node: role.node }), value: spec.read(role) })),
          spec.label,
        );
        if (!grouped) continue;
        const { reference, others } = grouped;
        for (const other of others.filter((bucket) => !spec.same(bucket.value, reference.value))) {
          findings.push({
            frames: unique([...other.frames, ...reference.frames]),
            ...(other.node && { node: other.node }),
            message: `${name}: ${spec.name} ${other.label} ở ${other.frames.join(', ')}, khác ${reference.label} ở ${reference.frames.join(', ')}`,
            measured: { [spec.name]: other.label, frames: other.frames },
            expected: { [spec.name]: reference.label, frames: reference.frames, tolerance: spec.tolerance },
          });
        }
      }
    }
    return findings;
  },
};

const reachable: ProjectRule = {
  id: 'C-XF-03',
  severity: 'should',
  run: (ctx) => {
    const screens = ctx.frames.filter((frame) => !frame.includes('@'));
    // Không có flows.json thì Chạy thử bắt đầu ở frame đầu, nên frame đầu là màn bắt đầu.
    const starts = new Set(ctx.flows && ctx.flows.flows.length > 0 ? ctx.flows.flows.map((flow) => flow.start) : screens.slice(0, 1));
    const reached = new Set<string>();
    for (const facts of ctx.facts) {
      for (const target of facts.navs) if (screenCodeOf(target) !== screenCodeOf(facts.frame)) reached.add(target);
    }
    return screens
      .filter((frame) => !starts.has(frame) && !reached.has(frame))
      .map((frame) => ({
        frames: [frame],
        node: frame,
        message: `${frame} không có màn nào dẫn tới`,
        measured: { incoming: 0 },
        expected: `Ít nhất một data-nav="${frame}" ở màn khác, hoặc là start của một luồng trong flows.json`,
      }));
  },
};

const MIN_TREE_SIZE = 3;
const MAX_REPEATS = 2;

const repeatedIllustration: ProjectRule = {
  id: 'C-XF-04',
  severity: 'hint',
  run: (ctx) => {
    // Khối minh hoạ: không bấm được và có ít nhất hai role con.
    const eligible = (block: FrameFacts['blocks'][number]) => !block.interactive && block.size >= MIN_TREE_SIZE && !isSystemRole(block.tree.split('(')[0] ?? '');
    const byTree = new Map<string, { frame: string; node?: string; facts: FrameFacts; index: number }[]>();
    for (const facts of ctx.facts) {
      for (const [index, block] of facts.blocks.entries()) {
        if (eligible(block)) byTree.set(block.tree, [...(byTree.get(block.tree) ?? []), { frame: facts.frame, ...(block.node && { node: block.node }), facts, index }]);
      }
    }
    const screensOf = (frames: string[]) => unique(frames.map((frame) => screenCodeOf(frame) ?? frame));
    const repeated = new Set([...byTree].filter(([, items]) => screensOf(items.map((item) => item.frame)).length > MAX_REPEATS).map(([tree]) => tree));
    // Khối nằm trong một khối lặp khác thì đã được báo cùng khối ngoài.
    const nested = (facts: FrameFacts, index: number) => {
      for (let parent = facts.blocks[index]?.parent ?? null; parent !== null; parent = facts.blocks[parent]?.parent ?? null) {
        const block = facts.blocks[parent];
        if (block && eligible(block) && repeated.has(block.tree)) return true;
      }
      return false;
    };
    const findings: RawProjectFinding[] = [];
    for (const tree of repeated) {
      const items = byTree.get(tree) ?? [];
      if (items.every((item) => nested(item.facts, item.index))) continue;
      const frames = unique(items.map((item) => item.frame));
      const screens = screensOf(frames);
      const node = items.find((item) => item.node)?.node;
      findings.push({
        frames,
        ...(node && { node }),
        message: `Bố cục minh hoạ lặp ở ${screens.length} màn (${screens.join(', ')}): ${tree}`,
        measured: { screens: screens.length, tree },
        expected: `Không quá ${MAX_REPEATS} màn`,
      });
    }
    return findings;
  },
};

/** Luật xuyên màn theo thứ tự mã (docs/05 mục 1.8). */
export const xfRules: ProjectRule[] = [fixtureConsistency, roleConsistency, reachable, repeatedIllustration];
