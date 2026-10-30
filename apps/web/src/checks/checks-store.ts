import type { CheckCounts, ProjectChecksResponse, RenderErrorRecord, WaivedFinding } from '@studio/contract';

export type ThemeStatus = 'running' | 'ready' | 'error';

const NO_COUNTS: CheckCounts = { block: 0, should: 0, hint: 0 };

/** Kết quả kiểm của một frame ở một theme, kèm kết quả cũ khi đang chạy lại hoặc bộ kiểm lỗi. */
export interface ThemeResult {
  status: ThemeStatus;
  /** Vi phạm của lần kiểm xong gần nhất; `null` là chưa từng có kết quả (chạy lần đầu). */
  findings: readonly WaivedFinding[] | null;
  /** Số vi phạm chưa miễn trừ của `findings`. */
  counts: CheckCounts;
  /** Lúc lần kiểm xong gần nhất chạy xong. */
  ranAt: string | null;
  /** Lý do khi `status` là `error`. */
  error: RenderErrorRecord | null;
}

export type FrameResult = Readonly<Record<string, ThemeResult>>;

/** Chấm trên nhãn frame: một trong ba dạng, hoặc không có gì (frame không lỗi Chặn). */
export type FrameBadge =
  | { kind: 'running' }
  | { kind: 'unknown' }
  | { kind: 'block'; count: number; byTheme: ReadonlyArray<{ theme: string; count: number }> };

export interface ChecksState {
  loaded: boolean;
  /** Theme của project, theme đầu là mặc định. */
  themes: readonly string[];
  frames: Readonly<Record<string, FrameResult>>;
  badges: ReadonlyMap<string, FrameBadge>;
}

const EMPTY: ChecksState = { loaded: false, themes: [], frames: {}, badges: new Map() };

/** Gộp phản hồi `GET checks` vào kết quả đang có: `pending` hay `error` giữ lại kết quả cũ của cùng (frame, theme). */
export function mergeChecks(previous: ChecksState, response: ProjectChecksResponse): ChecksState {
  const frames: Record<string, FrameResult> = {};
  for (const [id, summary] of Object.entries(response.frames)) {
    const themes: Record<string, ThemeResult> = {};
    for (const theme of response.themes) {
      const next = summary.themes[theme];
      const old = previous.frames[id]?.[theme];
      if (!next) continue;
      if (next.status === 'ready') {
        themes[theme] = { status: 'ready', findings: next.findings ?? [], counts: next.counts, ranAt: next.ranAt ?? null, error: null };
      } else {
        themes[theme] = {
          status: next.status === 'error' ? 'error' : 'running',
          findings: old?.findings ?? null,
          counts: old?.counts ?? NO_COUNTS,
          ranAt: old?.ranAt ?? null,
          error: next.error ?? null,
        };
      }
    }
    frames[id] = themes;
  }
  return { loaded: true, themes: response.themes, frames, badges: badgesOf(frames, response.themes) };
}

/** Chấm của một frame: đang chạy (ở bất kỳ theme nào) thì vòng; còn lỗi Chặn chưa miễn trừ thì số; có theme không kiểm được thì dấu hỏi. */
export function badgeOf(result: FrameResult | undefined, themes: readonly string[]): FrameBadge | null {
  if (!result) return null;
  const list = themes.flatMap((theme) => (result[theme] ? [{ theme, result: result[theme] as ThemeResult }] : []));
  if (list.some((item) => item.result.status === 'running')) return { kind: 'running' };
  const byTheme = list.filter((item) => item.result.counts.block > 0).map((item) => ({ theme: item.theme, count: item.result.counts.block }));
  if (byTheme.length > 0) return { kind: 'block', count: byTheme.reduce((sum, item) => sum + item.count, 0), byTheme };
  return list.some((item) => item.result.status === 'error') ? { kind: 'unknown' } : null;
}

function badgesOf(frames: Readonly<Record<string, FrameResult>>, themes: readonly string[]): Map<string, FrameBadge> {
  const badges = new Map<string, FrameBadge>();
  for (const [id, result] of Object.entries(frames)) {
    const badge = badgeOf(result, themes);
    if (badge) badges.set(id, badge);
  }
  return badges;
}

/** Tổng lỗi Chặn chưa miễn trừ, mọi theme, của các frame trong `ids` (không có `ids` thì cả project). */
export function blockTotal(state: ChecksState, ids?: readonly string[]): number {
  const frames = ids ?? Object.keys(state.frames);
  let total = 0;
  for (const id of frames) for (const result of Object.values(state.frames[id] ?? {})) total += result.counts.block;
  return total;
}

/** Kết quả kiểm của project, nằm ngoài React: `frame.checks`, `frame.error` và `project.updated` chỉ vẽ lại phần nghe nó. */
export class ChecksStore {
  #state: ChecksState = EMPTY;
  readonly #listeners = new Set<() => void>();

  get state(): ChecksState {
    return this.#state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  badge = (frame: string): FrameBadge | null => this.#state.badges.get(frame) ?? null;

  setData(response: ProjectChecksResponse): void {
    this.#state = mergeChecks(this.#state, response);
    for (const listener of this.#listeners) listener();
  }
}
