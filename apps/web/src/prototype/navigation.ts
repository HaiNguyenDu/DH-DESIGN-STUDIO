/** Minimal prototype history: a stack of frame ids, never empty. */
export type NavHistory = readonly [string, ...string[]];

export const startHistory = (start: string): NavHistory => [start];

export const currentFrame = (history: NavHistory): string => history[history.length - 1] ?? history[0];

export const canGoBack = (history: NavHistory): boolean => history.length > 1;

export const pushFrame = (history: NavHistory, id: string): NavHistory => [...history, id];

export const popFrame = (history: NavHistory): NavHistory =>
  canGoBack(history) ? (history.slice(0, -1) as unknown as NavHistory) : history;
