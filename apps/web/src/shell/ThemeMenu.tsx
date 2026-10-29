import { useRef, useState } from 'react';
import { vi } from '../i18n/vi.js';
import { useStudioTheme } from '../theme/StudioThemeProvider.js';
import type { StudioThemePreference } from '../theme/studio-theme.js';
import { Icon } from './Icon.js';
import { useDismiss } from './useDismiss.js';

const OPTIONS: Array<{ value: StudioThemePreference; label: string }> = [
  { value: 'system', label: vi.studioTheme.system },
  { value: 'light', label: vi.studioTheme.light },
  { value: 'dark', label: vi.studioTheme.dark },
];

/** Menu theme của Studio (chrome). Theme của app được thiết kế là công tắc riêng trên canvas. */
export function ThemeMenu() {
  const { preference, theme, setPreference } = useStudioTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));

  return (
    <div className="theme-wrap" ref={ref}>
      <button
        className="btn btn--icon btn--sm has-tip"
        type="button"
        aria-label={vi.topbar.themeButton}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={theme === 'dark' ? 'moon' : 'sun'} />
        <span className="tooltip">{vi.topbar.themeButton}</span>
      </button>
      {open && (
        <div className="menu pop-menu" role="menu" aria-label={vi.studioTheme.menu}>
          {OPTIONS.map((option) => (
            <button
              key={option.value}
              className="menu__item"
              role="menuitemradio"
              aria-checked={preference === option.value}
              type="button"
              onClick={() => {
                setPreference(option.value);
                setOpen(false);
              }}
            >
              <span className="check-slot">{preference === option.value && <Icon name="check" />}</span>
              <span className="menu__label">{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
