import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ProjectSummary } from '@studio/contract';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';
import type { IconName } from '../shell/icon-paths.js';
import { useDismiss } from '../shell/useDismiss.js';

export type ContextAction = 'open' | 'rename' | 'cover' | 'archive' | 'unarchive' | 'copy-path';

interface ContextMenuProps {
  project: ProjectSummary;
  x: number;
  y: number;
  onAction: (action: ContextAction) => void;
  onClose: () => void;
}

/** Menu chuột phải trên card: Mở, Đổi tên, Chọn ảnh bìa, Lưu trữ (hoặc Khôi phục), Chép đường dẫn. */
export function ContextMenu({ project, x, y, onAction, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x, y });
  useDismiss(ref, true, onClose);

  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setPosition({ x: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)) });
  }, [x, y]);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);

  const archived = project.status === 'archived';
  const items: Array<{ action: ContextAction; label: string; icon: IconName }> = [
    { action: 'open', label: vi.contextMenu.open, icon: 'open' },
    { action: 'rename', label: vi.contextMenu.rename, icon: 'pencil' },
    { action: 'cover', label: vi.contextMenu.setCover, icon: 'image' },
    { action: 'copy-path', label: vi.contextMenu.copyPath, icon: 'copy' },
    { action: archived ? 'unarchive' : 'archive', label: archived ? vi.contextMenu.unarchive : vi.contextMenu.archive, icon: 'archive' },
  ];

  const onKeyDown = (event: React.KeyboardEvent) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') buttons[(index + 1) % buttons.length]?.focus();
    else if (event.key === 'ArrowUp') buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    else return;
    event.preventDefault();
  };

  return (
    <div className="menu ctx-menu" ref={ref} role="menu" aria-label={vi.contextMenu.label} style={{ left: position.x, top: position.y }} onKeyDown={onKeyDown}>
      {items.map((item) => (
        <button key={item.action} className="menu__item" role="menuitem" type="button" onClick={() => onAction(item.action)}>
          <Icon name={item.icon} />
          <span className="menu__label">{item.label}</span>
        </button>
      ))}
    </div>
  );
}
