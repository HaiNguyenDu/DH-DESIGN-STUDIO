import { useEffect, useRef, useState, type ReactNode } from 'react';
import { vi } from '../i18n/vi.js';
import { Icon } from '../shell/Icon.js';

/** Phản hồi "Đã chép" hiện 1,5 s (AC17). */
export const COPIED_MS = 1500;

interface CopyValueProps {
  /** Chuỗi chép vào clipboard, đúng chuỗi đang hiện. */
  value: string;
  /** Nhãn khoá hiện trước giá trị (`W`, `Cỡ`); không chép. */
  label?: string;
  /** Độ rộng tối thiểu của nhãn khoá, để các hàng thẳng cột. */
  labelWidth?: number;
  mono?: boolean;
  /** Ô màu đứng trước giá trị. */
  swatch?: string;
  /** Tooltip hiện phía dưới (giá trị nằm sát mép trên của panel). */
  tipBelow?: boolean;
  className?: string;
  ariaLabel?: string;
  children?: ReactNode;
}

/** Một giá trị trong panel Inspect: bấm để chép, tooltip "Bấm để chép", rồi "Đã chép" kèm icon check. */
export function CopyValue({ value, label, labelWidth, mono, swatch, tipBelow, className, ariaLabel, children }: CopyValueProps) {
  const [copied, setCopied] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  // Tooltip là phần tử anh em của nút và chỉ có trong DOM khi hover hoặc focus: chữ của nút luôn đúng bằng giá trị.
  return (
    <span
      className={`ival-wrap has-tip${focused ? ' is-hover' : ''}${tipBelow ? ' tip-below' : ''}${className ? ` ${className}` : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        className={`ival${mono ? ' ival--mono' : ''}${copied ? ' is-copied' : ''}`}
        style={labelWidth ? { ['--k' as string]: `${labelWidth}px` } : undefined}
        aria-label={ariaLabel}
        aria-live="polite"
        onClick={copy}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        {swatch && <span className="swatch" style={{ ['--swatch' as string]: swatch }} aria-hidden="true" />}
        {label && <span className="ival__key">{label}</span>}
        <span className="ival__text">{children ?? value}</span>
        <span className="ival__done"><Icon name="check" size={12} />{vi.inspect.copied}</span>
      </button>
      {(hovered || focused) && !copied && <span className="tooltip" role="tooltip">{vi.inspect.copyTip}</span>}
    </span>
  );
}
