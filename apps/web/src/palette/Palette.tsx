import { useEffect, useMemo, useRef, useState } from 'react';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import { filterItems, highlight, type PaletteGroup, type PaletteItem } from './filter.js';

const GROUP_LABEL: Record<PaletteGroup, string> = {
  screens: vi.palette.groupScreens,
  commands: vi.palette.groupCommands,
  projects: vi.palette.groupProjects,
};

function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlight(text, query).map((part, index) => (part.hit ? <span key={index} className="hit">{part.text}</span> : <span key={index}>{part.text}</span>))}
    </>
  );
}

/** Bảng lệnh ⌘K: tìm mã màn, tên màn, lệnh, project. ↑↓ chọn, Enter chạy, Esc đóng. */
export function Palette({ items, onClose }: { items: PaletteItem[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const results = useMemo(() => filterItems(items, query), [items, query]);
  const current = Math.min(active, Math.max(0, results.length - 1));

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current, results]);

  const close = () => {
    setLeaving(true);
    setTimeout(onClose, 140);
  };
  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    item.run();
    onClose();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(Math.min(current + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(results[current]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  let lastGroup: PaletteGroup | null = null;
  return (
    <div className="scrim" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div className={`palette${leaving ? ' is-leaving' : ''}`} role="dialog" aria-modal="true" aria-label={vi.palette.ariaLabel} onKeyDown={onKeyDown}>
        <div className="palette__search">
          <Icon name="search" />
          <input
            className="palette__input"
            value={query}
            autoFocus
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="palette-list"
            aria-autocomplete="list"
            aria-activedescendant={results[current] ? `palette-opt-${results[current].id}` : undefined}
            aria-label={vi.palette.input}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
          />
          <span className="kbd kbd--box" aria-hidden="true">Esc</span>
        </div>
        {results.length > 0 ? (
          <div className="palette__list" id="palette-list" role="listbox" aria-label={vi.palette.results} ref={listRef}>
            {results.map((item, index) => {
              const header = item.group !== lastGroup;
              lastGroup = item.group;
              return (
                <div key={item.id} role="presentation">
                  {header && <div className="palette__group" role="presentation">{GROUP_LABEL[item.group]}</div>}
                  <div
                    className="palette__row"
                    id={`palette-opt-${item.id}`}
                    role="option"
                    aria-selected={index === current}
                    onMouseMove={() => index !== current && setActive(index)}
                    onClick={() => run(item)}
                  >
                    {item.code ? <span className="palette__code mono"><Highlighted text={item.code} query={query} /></span> : <Icon name={item.group === 'projects' ? 'folder' : 'frame'} />}
                    <span className="palette__name"><Highlighted text={item.name} query={query} /></span>
                    <span className="palette__meta">{item.meta}</span>
                    {item.keys ? <span className="kbd">{item.keys}</span> : index === current ? <span className="kbd" aria-hidden="true">↵</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="palette__empty" role="status">
            <span className="palette__empty-title">{vi.palette.noResults(query.trim())}</span>
            <span>{vi.palette.noResultsHint}</span>
          </div>
        )}
        <div className="palette__footer">
          <span><span className="kbd kbd--box">↑↓</span>{vi.palette.choose}</span>
          <span><span className="kbd kbd--box">Enter</span>{vi.palette.run}</span>
          <span><span className="kbd kbd--box">Esc</span>{vi.palette.close}</span>
        </div>
      </div>
    </div>
  );
}
