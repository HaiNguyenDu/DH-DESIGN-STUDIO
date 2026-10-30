import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PaletteItem } from './filter.js';
import { Palette } from './Palette.js';

interface PaletteValue {
  open: () => void;
}

const PaletteContext = createContext<PaletteValue | null>(null);
const ItemsContext = createContext<(items: PaletteItem[]) => void>(() => undefined);

/** Giữ trạng thái đóng/mở của ⌘K. Trang hiện tại đăng ký các mục tìm được bằng `usePaletteItems`. */
export function PaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PaletteItem[]>([]);
  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const value = useMemo(() => ({ open: show }), [show]);
  return (
    <PaletteContext.Provider value={value}>
      <ItemsContext.Provider value={setItems}>{children}</ItemsContext.Provider>
      {open && <Palette items={items} onClose={close} />}
    </PaletteContext.Provider>
  );
}

export function usePalette(): PaletteValue {
  const value = useContext(PaletteContext);
  if (!value) throw new Error('usePalette phải nằm trong PaletteProvider');
  return value;
}

/** Đăng ký các mục của trang này vào ⌘K; gỡ khi trang đóng. */
export function usePaletteItems(items: PaletteItem[]): void {
  const set = useContext(ItemsContext);
  useEffect(() => {
    set(items);
    return () => set([]);
  }, [set, items]);
}
