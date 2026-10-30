import type { GateBlockedError } from '@studio/contract';
import type { ChecksState } from './checks-store.js';
import type { WaiverTarget } from './WaiverDialog.js';
import type { CheckRow } from './view.js';

export type BlockingItem = GateBlockedError['blocking'][number];

const RULE_ID = /^C-[A-Z][A-Z0-9]*-\d{2}$/;

/** Node gốc của frame: mã màn cho frame màn hình và trạng thái (`S07@het-gio` → `S07`). Vi phạm không có node khớp node này. */
export const rootNode = (frame: string): string => frame.split('@')[0] as string;

const nodeOf = (item: { frame: string; node?: string }): string => item.node ?? rootNode(item.frame);

/** Số lỗi Chặn đang giữ màn lại, tổng và theo theme (theo thứ tự theme của project, chỉ theme có lỗi). */
export function blockedCounts(blocking: readonly BlockingItem[], themes: readonly string[]): { total: number; byTheme: Array<{ theme: string; count: number }> } {
  const names = [...themes, ...blocking.map((item) => item.theme)].filter((theme, index, all) => all.indexOf(theme) === index);
  const byTheme = names.map((theme) => ({ theme, count: blocking.filter((item) => item.theme === theme).length })).filter((item) => item.count > 0);
  return { total: blocking.length, byTheme };
}

/** Miễn trừ cho một dòng ở panel Kiểm. */
export const targetOfRow = (row: CheckRow): WaiverTarget => ({
  frame: row.frame,
  rule: row.finding.rule,
  severity: row.finding.severity,
  theme: row.finding.theme,
  node: nodeOf({ frame: row.frame, node: row.finding.node }),
  message: row.finding.message,
  measured: row.finding.measured,
  expected: row.finding.expected,
});

/** Lỗi Chặn chưa miễn trừ đầu tiên trong danh sách bị từ chối. Mục không phải vi phạm của luật (frame không kiểm được) không miễn trừ được. */
export function firstWaivable(blocking: readonly BlockingItem[], state: ChecksState): WaiverTarget | null {
  const item = blocking.find((candidate) => RULE_ID.test(candidate.rule));
  if (!item) return null;
  const node = nodeOf(item);
  const finding = state.frames[item.frame]?.[item.theme]?.findings?.find((candidate) => candidate.rule === item.rule && nodeOf({ frame: item.frame, node: candidate.node }) === node);
  return { frame: item.frame, rule: item.rule, severity: 'block', theme: item.theme, node, message: item.message, measured: finding?.measured, expected: finding?.expected };
}

/** Bỏ khỏi danh sách các lỗi vừa được miễn trừ. Miễn trừ khớp (luật, frame, node) ở mọi theme. */
export const withoutWaived = (blocking: readonly BlockingItem[], target: WaiverTarget): BlockingItem[] =>
  blocking.filter((item) => !(item.rule === target.rule && item.frame === target.frame && nodeOf(item) === target.node));
