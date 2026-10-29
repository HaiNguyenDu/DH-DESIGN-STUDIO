import type { ReactNode } from 'react';
import { vi } from '../i18n/vi.js';
import { usePalette } from '../palette/PaletteProvider.js';
import { Icon } from './Icon.js';
import { ThemeMenu } from './ThemeMenu.js';

export function SearchTrigger() {
  const palette = usePalette();
  return (
    <button className="search-trigger" type="button" aria-label={vi.topbar.searchAria} onClick={palette.open}>
      <Icon name="search" />
      <span className="search-trigger__text">{vi.topbar.search}</span>
      <span className="kbd kbd--box" aria-hidden="true">⌘K</span>
    </button>
  );
}

/** Thanh trên 48 px. Trang chủ dùng mặc định (thương hiệu, tìm kiếm, theme); canvas truyền `children` riêng. */
export function Topbar({ children }: { children?: ReactNode }) {
  if (children) return <header className="topbar">{children}</header>;
  return (
    <header className="topbar">
      <div className="topbar__brand text-subhead">{vi.app.title}</div>
      <span className="topbar__spacer" />
      <SearchTrigger />
      <span className="topbar__spacer" />
      <ThemeMenu />
    </header>
  );
}
