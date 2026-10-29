import type { ReactNode } from 'react';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: Array<{ value: T; label: ReactNode }>;
  onChange: (value: T) => void;
  fill?: boolean;
  className?: string;
}

/** Nhóm radio dạng segmented có thumb trượt (200 ms spring, chỉ transform). */
export function Segmented<T extends string>({ label, value, options, onChange, fill, className }: SegmentedProps<T>) {
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  return (
    <div
      className={`seg seg--boxed seg--thumb seg--n${options.length}${fill ? ' seg--fill' : ''}${className ? ` ${className}` : ''}`}
      role="radiogroup"
      aria-label={label}
      style={{ ['--i' as string]: index, ['--n' as string]: options.length }}
    >
      {options.map((option) => (
        <button key={option.value} className="seg__item" role="radio" aria-checked={option.value === value} type="button" onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
      <span className="seg__thumb" aria-hidden="true" />
    </div>
  );
}
