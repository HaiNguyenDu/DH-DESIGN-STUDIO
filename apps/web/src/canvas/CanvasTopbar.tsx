import { useRef, useState } from 'react';
import { vi } from '../i18n/vi.js';
import { LanShare } from '../lan/LanShare.js';
import { homePath, navigate } from '../router.js';
import { Icon } from '../shell/Icon.js';
import { Segmented } from '../shell/Segmented.js';
import { ThemeMenu } from '../shell/ThemeMenu.js';
import { SearchTrigger, Topbar } from '../shell/Topbar.js';
import { useDismiss } from '../shell/useDismiss.js';
import { PAGE_LABEL } from './LayerPanel.js';
import { MODE_KEYS, type CanvasMode } from './modes.js';

export type ZoomAction = 'in' | 'out' | 'all' | 'selection' | '50' | '100' | '200';

interface CanvasTopbarProps {
  workspace: string;
  project: string;
  workspaceName: string;
  projectName: string;
  pages: Array<{ id: string }>;
  pageId: string;
  onPage: (id: 'design' | 'system') => void;
  mode: CanvasMode;
  onMode: (mode: CanvasMode) => void;
  zoomPercent: number;
  onZoom: (action: ZoomAction) => void;
  themes: string[];
  appTheme: string;
  onAppTheme: (theme: string) => void;
  /** Mở Prototype từ nút; `opener` là nút để trả focus khi thoát. */
  onPrototype: (opener: HTMLElement) => void;
  /** Project chưa có frame nào thì không chạy thử được. */
  prototypeDisabled: boolean;
}

const MODES: Array<{ value: CanvasMode; label: string; icon: 'pointer' | 'ruler' | 'msg' }> = [
  { value: 'view', label: vi.canvas.modeView, icon: 'pointer' },
  { value: 'inspect', label: vi.canvas.modeInspect, icon: 'ruler' },
  { value: 'comment', label: vi.canvas.modeComment, icon: 'msg' },
];

const THEME_LABEL: Record<string, string> = { light: vi.canvas.appThemeLight, dark: vi.canvas.appThemeDark };

/** Thanh trên của canvas: về trang chủ, breadcrumb, chọn page, ô zoom, theme app, ⌘K, Chia sẻ (xem qua LAN), theme Studio. */
export function CanvasTopbar(props: CanvasTopbarProps) {
  const { workspace, project, workspaceName, projectName, pages, pageId, onPage, mode, onMode, zoomPercent, onZoom, themes, appTheme, onAppTheme, onPrototype, prototypeDisabled } = props;
  const [zoomOpen, setZoomOpen] = useState(false);
  const zoomRef = useRef<HTMLDivElement>(null);
  useDismiss(zoomRef, zoomOpen, () => setZoomOpen(false));
  const home = homePath(workspace);
  const items: Array<{ action: ZoomAction; label: string; keys?: string; separator?: boolean }> = [
    { action: 'in', label: vi.canvas.zoomIn, keys: '⌘=' },
    { action: 'out', label: vi.canvas.zoomOut, keys: '⌘-' },
    { action: 'all', label: vi.canvas.zoomFitAll, keys: '⇧1', separator: true },
    { action: 'selection', label: vi.canvas.zoomFitSelection, keys: '⇧2' },
    { action: '50', label: vi.canvas.zoom50, separator: true },
    { action: '100', label: vi.canvas.zoomReset, keys: '⇧0' },
    { action: '200', label: vi.canvas.zoom200 },
  ];

  return (
    <Topbar>
      <a
        className="btn btn--icon"
        href={home}
        aria-label={vi.topbar.homeOf(workspaceName)}
        onClick={(event) => {
          event.preventDefault();
          navigate(home);
        }}
      >
        <Icon name="chev-l" size={20} />
      </a>
      <nav className="crumbs" aria-label={vi.topbar.breadcrumb}>
        <a
          className="crumbs__item"
          href={home}
          onClick={(event) => {
            event.preventDefault();
            navigate(home);
          }}
        >
          {workspaceName}
        </a>
        <span className="crumbs__sep" aria-hidden="true">/</span>
        <span className="crumbs__current" style={{ cursor: 'default' }}>{projectName}</span>
      </nav>
      <label className="field field--sm">
        <span className="sr-only">{vi.canvas.page}</span>
        <span className="field__control">
          <select className="field__select" value={pageId} onChange={(event) => onPage(event.target.value as 'design' | 'system')}>
            {pages.map((page) => <option key={page.id} value={page.id}>{PAGE_LABEL[page.id as 'design' | 'system']}</option>)}
          </select>
          <Icon name="chev" size={12} className="field__chevron" />
        </span>
      </label>
      <span className="topbar__spacer" />
      <div className="seg" role="radiogroup" aria-label={vi.canvas.mode}>
        {MODES.map((item) => (
          <button key={item.value} className="seg__item" type="button" role="radio" aria-checked={mode === item.value} title={vi.canvas.modeHint(item.label, MODE_KEYS[item.value])} onClick={() => onMode(item.value)}>
            <Icon name={item.icon} />
            {item.label}
            <span className="kbd">{MODE_KEYS[item.value]}</span>
          </button>
        ))}
      </div>
      <button className="btn btn--secondary btn--sm" type="button" disabled={prototypeDisabled} aria-keyshortcuts="P" title={vi.canvas.modeHint(vi.prototype.run, 'P')} onClick={(event) => onPrototype(event.currentTarget)}>
        <Icon name="play" />
        {vi.prototype.run}
        <span className="kbd" aria-hidden="true">P</span>
      </button>
      <span className="topbar__spacer" />
      <SearchTrigger />
      <span className="topbar__spacer" />
      <div className="zoomwrap" ref={zoomRef}>
        <button className="btn glass zoom-btn" type="button" aria-haspopup="menu" aria-expanded={zoomOpen} aria-label={vi.canvas.zoomAria} onClick={() => setZoomOpen((open) => !open)}>
          <span className="mono" data-testid="zoom-percent">{zoomPercent}%</span>
          <Icon name="chev" size={12} />
        </button>
        {zoomOpen && (
          <div className="menu" role="menu" aria-label={vi.canvas.zoomMenu}>
            {items.map((item) => (
              <div key={item.action} role="none">
                {item.separator && <hr className="menu__sep" />}
                <button
                  className="menu__item"
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    onZoom(item.action);
                    setZoomOpen(false);
                  }}
                >
                  <span className="menu__label">{item.label}</span>
                  {item.keys && <span className="kbd">{item.keys}</span>}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      {themes.length > 1 && (
        <>
          <span className="topbar__sep" />
          <div className="app-theme">
            <span className="app-theme__label">{vi.canvas.appTheme}</span>
            <Segmented
              label={vi.canvas.appTheme}
              value={appTheme}
              onChange={onAppTheme}
              options={themes.map((theme) => ({ value: theme, label: THEME_LABEL[theme] ?? theme }))}
            />
          </div>
        </>
      )}
      <span className="topbar__sep" />
      <LanShare workspace={workspace} project={project} projectName={projectName} />
      <span className="topbar__sep" />
      <ThemeMenu />
    </Topbar>
  );
}
