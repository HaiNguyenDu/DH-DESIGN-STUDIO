import { useEffect, useRef, useState } from 'react';
import { Icon } from '../shell/Icon.js';

const FEEDBACK_MS = 1600;

interface CopyButtonProps {
  text: string;
  label: string;
  doneLabel: string;
  /** Có chữ bên cạnh icon (nút "Chép" của câu lệnh) hay chỉ icon (đường dẫn). */
  withText?: boolean;
  className?: string;
}

/** Nút chép vào clipboard; hiện "Đã chép" trong 1,6 s. */
export function CopyButton({ text, label, doneLabel, withText, className }: CopyButtonProps) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), FEEDBACK_MS);
  };

  return (
    <button className={`btn ${withText ? 'btn--secondary' : 'btn--icon'} btn--sm${done ? ' is-copied' : ''}${className ? ` ${className}` : ''}`} type="button" aria-label={done ? doneLabel : label} onClick={copy}>
      <Icon name={done ? 'check' : 'copy'} />
      {(withText || done) && <span>{done ? doneLabel : label}</span>}
    </button>
  );
}
