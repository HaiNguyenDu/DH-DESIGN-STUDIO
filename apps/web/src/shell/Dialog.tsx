import { useEffect, useRef, useState, type ReactNode } from 'react';
import { vi } from '../i18n/vi.js';
import { Icon } from './Icon.js';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  /** Form trong hộp thoại: nút gửi ở chân gắn với form này. */
  formId?: string;
  onSubmitShortcut?: () => void;
}

/** Hộp thoại tầng 4 trên lớp phủ blur. Esc, nút đóng, bấm nền đều đóng; focus ở lại trong hộp thoại. */
export function Dialog({ title, onClose, children, footer, onSubmitShortcut }: DialogProps) {
  const [leaving, setLeaving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef<Element | null>(document.activeElement);

  const close = () => {
    setLeaving(true);
    setTimeout(onClose, 140);
  };

  useEffect(() => {
    const opener = previous.current as HTMLElement | null;
    return () => opener?.focus?.();
  }, []);

  const submitRef = useRef(onSubmitShortcut);
  submitRef.current = onSubmitShortcut;
  const closeRef = useRef(close);
  closeRef.current = close;

  // Nghe ở document: Esc vẫn đóng khi focus đang ở body (ví dụ sau khi nút gửi bị tắt).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        submitRef.current?.();
      } else if (event.key === 'Tab' && ref.current) {
        const focusable = [...ref.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]')];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) return;
        const active = document.activeElement;
        if (!ref.current.contains(active)) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <div className="scrim" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div className={`dialog${leaving ? ' is-leaving' : ''}`} ref={ref} role="dialog" aria-modal="true" aria-label={title}>
        <div className="dialog__header">
          <h2 className="dialog__title">{title}</h2>
          <button className="btn btn--icon btn--sm" type="button" aria-label={vi.newProject.close} onClick={close}>
            <Icon name="x" />
          </button>
        </div>
        {children}
        <div className="dialog__footer">{footer}</div>
      </div>
    </div>
  );
}
