import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { applyStudioTheme, readPreference, resolveStudioTheme, savePreference, systemPrefersDark, type StudioTheme, type StudioThemePreference } from './studio-theme.js';

interface StudioThemeValue {
  preference: StudioThemePreference;
  theme: StudioTheme;
  setPreference: (preference: StudioThemePreference) => void;
  /** Đổi nhanh giữa sáng và tối (bảng lệnh). */
  toggle: () => void;
}

const StudioThemeContext = createContext<StudioThemeValue | null>(null);

/** Áp theme Studio lên `<html data-studio-theme>`. Không đụng tới theme của app trong frame. */
export function StudioThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<StudioThemePreference>(() => readPreference(localStorage));
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const theme = resolveStudioTheme(preference, systemDark);
  useEffect(() => applyStudioTheme(document.documentElement, theme), [theme]);

  const setPreference = useCallback((next: StudioThemePreference) => {
    savePreference(localStorage, next);
    setPreferenceState(next);
  }, []);
  const toggle = useCallback(() => setPreference(theme === 'dark' ? 'light' : 'dark'), [setPreference, theme]);

  const value = useMemo(() => ({ preference, theme, setPreference, toggle }), [preference, theme, setPreference, toggle]);
  return <StudioThemeContext.Provider value={value}>{children}</StudioThemeContext.Provider>;
}

export function useStudioTheme(): StudioThemeValue {
  const value = useContext(StudioThemeContext);
  if (!value) throw new Error('useStudioTheme phải nằm trong StudioThemeProvider');
  return value;
}
