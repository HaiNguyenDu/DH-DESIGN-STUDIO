/**
 * Theme của Studio (chrome: thanh trên, panel, menu). Tách khỏi theme của app được thiết kế: theme app là một
 * công tắc riêng trên canvas và chỉ áp vào frame, không đổi `data-studio-theme`.
 */
export type StudioThemePreference = 'system' | 'light' | 'dark';
export type StudioTheme = 'light' | 'dark';

export const STORAGE_KEY = 'studio.theme';
export const THEME_ATTRIBUTE = 'data-studio-theme';

export const isPreference = (value: unknown): value is StudioThemePreference => value === 'system' || value === 'light' || value === 'dark';

export const resolveStudioTheme = (preference: StudioThemePreference, systemPrefersDark: boolean): StudioTheme =>
  preference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : preference;

export function readPreference(storage: Pick<Storage, 'getItem'>): StudioThemePreference {
  try {
    const stored = storage.getItem(STORAGE_KEY);
    return isPreference(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function savePreference(storage: Pick<Storage, 'setItem'>, preference: StudioThemePreference): void {
  try {
    storage.setItem(STORAGE_KEY, preference);
  } catch {
    // Trình duyệt chặn lưu trữ: theme vẫn đổi cho phiên hiện tại.
  }
}

export function applyStudioTheme(root: Pick<HTMLElement, 'setAttribute'>, theme: StudioTheme): void {
  root.setAttribute(THEME_ATTRIBUTE, theme);
}

export const systemPrefersDark = (): boolean => window.matchMedia('(prefers-color-scheme: dark)').matches;
