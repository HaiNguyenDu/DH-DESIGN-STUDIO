import type { CheckFinding, RenderErrorRecord, WaivedFinding } from '@studio/contract';
import type { IconName } from '../shell/icon-paths.js';
import type { ChecksState, FrameResult, ThemeResult } from './checks-store.js';

export type Severity = CheckFinding['severity'];

export const SEVERITIES: readonly Severity[] = ['block', 'should', 'hint'];

export const SEVERITY_ICON: Record<Severity, IconName> = { block: 'octagon', should: 'warn', hint: 'info' };
export const SEVERITY_CLASS: Record<Severity, string> = { block: 'sev--blocker', should: 'sev--should', hint: 'sev--polish' };
export const SEVERITY_CHIP: Record<Severity, string> = { block: 'chip--blocker', should: 'chip--should', hint: 'chip--polish' };

/** Một vi phạm trong danh sách. `key` định danh vi phạm giữa các lần kiểm và giữa hai phạm vi (frame, project). */
export interface CheckRow {
  key: string;
  frame: string;
  finding: WaivedFinding;
}

export interface FrameGroups {
  block: CheckRow[];
  should: CheckRow[];
  hint: CheckRow[];
  /** Đã miễn trừ, mỗi (luật, node) một dòng dù vi phạm ở mấy theme. */
  waived: CheckRow[];
}

export interface ProjectGroup {
  frame: string;
  rows: CheckRow[];
}

export type ProjectGroups = Record<Severity, ProjectGroup[]>;

/** Trạng thái chung của phạm vi đang xem (docs/02: đang chạy có kết quả cũ, chạy lần đầu, bộ kiểm lỗi, có kết quả). */
export type ScopeState = 'running-first' | 'running' | 'error' | 'ready';

const themeResults = (results: readonly (FrameResult | undefined)[], themes: readonly string[]): ThemeResult[] =>
  results.flatMap((result) => themes.flatMap((theme) => (result?.[theme] ? [result[theme] as ThemeResult] : [])));

export function scopeState(results: readonly (FrameResult | undefined)[], themes: readonly string[]): ScopeState {
  const list = themeResults(results, themes);
  if (list.some((item) => item.status === 'running')) return list.every((item) => item.findings === null) ? 'running-first' : 'running';
  return list.some((item) => item.status === 'error') ? 'error' : 'ready';
}

/** Lỗi của bộ kiểm (mã và lý do từ `frame.error`), mỗi (mã, lý do) một lần, kèm theme đã gặp. */
export function checkerErrors(results: readonly (FrameResult | undefined)[], themes: readonly string[]): Array<{ error: RenderErrorRecord; themes: string[] }> {
  const found = new Map<string, { error: RenderErrorRecord; themes: string[] }>();
  for (const result of results) {
    for (const theme of themes) {
      const error = result?.[theme]?.error;
      if (!error) continue;
      const key = `${error.code}\n${error.message}`;
      const entry = found.get(key) ?? { error, themes: [] };
      entry.themes.push(theme);
      found.set(key, entry);
    }
  }
  return [...found.values()];
}

/** Lần kiểm xong gần nhất trong phạm vi (ISO), hoặc `null` khi chưa có. */
export function latestRanAt(results: readonly (FrameResult | undefined)[], themes: readonly string[]): string | null {
  const times = themeResults(results, themes).flatMap((item) => (item.ranAt ? [item.ranAt] : []));
  return times.length === 0 ? null : times.reduce((latest, time) => (time > latest ? time : latest));
}

/** Vi phạm của một frame theo thứ tự theme của project; `theme` khác `all` thì chỉ lấy theme đó. */
export function frameRows(frame: string, result: FrameResult | undefined, themes: readonly string[], theme: string): CheckRow[] {
  const seen = new Map<string, number>();
  const rows: CheckRow[] = [];
  for (const name of themes) {
    for (const finding of result?.[name]?.findings ?? []) {
      const base = `${frame}|${finding.theme}|${finding.rule}|${finding.node ?? ''}`;
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      if (theme === 'all' || finding.theme === theme) rows.push({ key: count === 0 ? base : `${base}#${count}`, frame, finding });
    }
  }
  return rows;
}

export function groupFrame(rows: readonly CheckRow[]): FrameGroups {
  const groups: FrameGroups = { block: [], should: [], hint: [], waived: [] };
  const waived = new Set<string>();
  for (const row of rows) {
    if (!row.finding.waived) {
      groups[row.finding.severity].push(row);
      continue;
    }
    const id = `${row.finding.rule}|${row.finding.node ?? ''}`;
    if (!waived.has(id)) groups.waived.push(row);
    waived.add(id);
  }
  return groups;
}

/** Cả project: mỗi mức, các frame có vi phạm chưa miễn trừ ở mức đó theo thứ tự frame của server. */
export function groupProject(state: ChecksState, theme: string): ProjectGroups {
  const groups: ProjectGroups = { block: [], should: [], hint: [] };
  for (const [frame, result] of Object.entries(state.frames)) {
    const byLevel = groupFrame(frameRows(frame, result, state.themes, theme));
    for (const level of SEVERITIES) if (byLevel[level].length > 0) groups[level].push({ frame, rows: byLevel[level] });
  }
  return groups;
}

export const countRows = (groups: readonly ProjectGroup[]): number => groups.reduce((sum, group) => sum + group.rows.length, 0);

/** Tìm lại vi phạm theo `key` sau khi kiểm xong (vi phạm đã được sửa thì không còn). */
export function findRow(state: ChecksState, frame: string, key: string): CheckRow | null {
  return frameRows(frame, state.frames[frame], state.themes, 'all').find((row) => row.key === key) ?? null;
}
