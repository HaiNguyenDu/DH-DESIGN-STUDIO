import { forwardRef, useMemo, useState, type ReactNode } from 'react';
import type { CanvasSection, FileError } from '@studio/contract';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { FrameInfo } from './frame-info.js';
import { buildLayerTree, screensWithErrors } from './layer-tree.js';
import { StatusMark } from './StatusControl.js';

/** Một dòng ở danh sách page; `level: 2` là page con (Tổng quan vòng nằm dưới page của vòng). */
export interface PageEntry {
  id: string;
  label: string;
  icon?: 'file' | 'bar-chart';
  level?: 2;
}

interface LayerPanelProps {
  pages: readonly PageEntry[];
  pageId: string;
  onPage: (id: string) => void;
  loading: boolean;
  sections: readonly CanvasSection[];
  frames: readonly FrameInfo[];
  selectedId: string | null;
  errors: readonly FileError[];
  onSelect: (id: string) => void;
  filter: string;
  onFilter: (value: string) => void;
  /** Dùng bởi ⌘K / ⌘F để đưa focus vào ô lọc. */
  filterRef: React.RefObject<HTMLInputElement | null>;
  hidden: boolean;
  /** Thay cây Layer của page thiết kế (page Review liệt kê màn của vòng kèm verdict). */
  layers?: ReactNode;
}

export const PAGE_LABEL = { design: vi.canvas.pageDesign, system: vi.canvas.pageSystem } as const;

/** Panel trái 256: Page và cây Layer (Section → Frame → Trạng thái), có ô lọc. */
export const LayerPanel = forwardRef<HTMLElement, LayerPanelProps>(function LayerPanel(props, ref) {
  const { pages, pageId, onPage, loading, sections, frames, selectedId, errors, onSelect, filter, onFilter, filterRef, hidden, layers } = props;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = useMemo(() => buildLayerTree(sections, frames, filter), [sections, frames, filter]);
  const broken = useMemo(() => screensWithErrors(errors), [errors]);
  const toggle = (id: string) =>
    setCollapsed((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <aside className="panel panel--left" ref={ref} aria-label={vi.canvas.leftPanel} aria-hidden={hidden || undefined} inert={hidden || undefined}>
      <section className="panel__section">
        <div className="panel__header"><h2 className="panel__title">{vi.canvas.page}</h2></div>
        {pages.map((page) => (
          <a
            key={page.id}
            className={`nav-row${page.level === 2 ? ' nav-row--sub' : ''}`}
            href="#"
            data-page={page.id}
            aria-current={page.id === pageId ? 'page' : undefined}
            onClick={(event) => {
              event.preventDefault();
              onPage(page.id);
            }}
          >
            <Icon name={page.icon ?? 'file'} />
            <span className="nav-row__name">{page.label}</span>
          </a>
        ))}
      </section>
      <section className="panel__section panel__section--grow">
        <div className="panel__header"><h2 className="panel__title">{vi.canvas.layer}</h2></div>
        <div className="panel__filter">
          <label className="field field--sm">
            <span className="sr-only">{vi.canvas.layerFilterAria}</span>
            <span className="field__control">
              <Icon name="search" />
              <input ref={filterRef} className="field__input" value={filter} placeholder={vi.canvas.layerFilter} autoComplete="off" onChange={(event) => onFilter(event.target.value)} />
            </span>
          </label>
        </div>
        {layers ?? (loading ? (
          <div aria-busy="true" aria-label={vi.canvas.loadingLayers}>
            {[96, 136, 120, 144, 88, 128].map((width) => (
              <div key={width} className="tree-row tree-row--loading"><span className="skeleton skeleton--line" style={{ width }} /></div>
            ))}
          </div>
        ) : frames.length === 0 ? (
          <p className="panel__hint">{vi.canvas.empty}</p>
        ) : (
          <div role="tree" aria-label={vi.canvas.layerTree}>
            {tree.map((group) => (
              <div key={group.id || 'loose'} role="group">
                {group.name && (
                  <div className="tree-row tree-row--section" role="treeitem" aria-level={1} aria-expanded={!collapsed.has(group.id)} tabIndex={0} onClick={() => toggle(group.id)} onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && toggle(group.id)}>
                    <span className="tree-row__toggle"><Icon name="chev" size={12} /></span>
                    <span className="tree-row__name">{group.name}</span>
                    <span className="nav-row__count">{group.frames.filter((frame) => frame.kind === 'screen').length}</span>
                  </div>
                )}
                {!collapsed.has(group.id) &&
                  group.frames.map((frame) => (
                    <div
                      key={frame.id}
                      className={`tree-row${frame.kind === 'state' ? ' tree-row--state' : ''}`}
                      role="treeitem"
                      aria-level={frame.kind === 'state' ? 3 : group.name ? 2 : 1}
                      aria-selected={frame.id === selectedId}
                      data-frame-row={frame.id}
                      tabIndex={0}
                      onClick={() => onSelect(frame.id)}
                      onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && onSelect(frame.id)}
                    >
                      {frame.kind === 'state' ? <Icon name="dashed" /> : <span className="tree-row__code mono">{frame.code}</span>}
                      <span className="tree-row__name">{frame.title}</span>
                      {frame.kind === 'screen' && frame.status && <StatusMark status={frame.status} />}
                      {frame.kind === 'screen' && broken.has(frame.id) && (
                        <span className="warn-chip" aria-label={vi.canvas.schemaWarn}><Icon name="warn" size={12} /></span>
                      )}
                      {frame.error && <span className="count count--error" aria-label={vi.canvas.renderError}><Icon name="alert" size={12} /></span>}
                    </div>
                  ))}
              </div>
            ))}
          </div>
        ))}
      </section>
    </aside>
  );
});
