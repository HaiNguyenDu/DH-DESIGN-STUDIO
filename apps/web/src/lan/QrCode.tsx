import { create } from 'qrcode';
import { useMemo } from 'react';

interface QrCodeProps {
  value: string;
  label: string;
  size?: number;
}

/** QR code as an SVG path; the white block around it is the quiet zone. Black on white in every theme. */
export function QrCode({ value, label, size = 176 }: QrCodeProps) {
  const { count, path } = useMemo(() => {
    const { modules } = create(value, { errorCorrectionLevel: 'M' });
    let d = '';
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
      }
    }
    return { count: modules.size, path: d };
  }, [value]);

  return (
    <span className="qr">
      <svg
        className="qr__img"
        width={size}
        height={size}
        viewBox={`0 0 ${count} ${count}`}
        role="img"
        aria-label={label}
        data-value={value}
      >
        <path d={path} />
      </svg>
    </span>
  );
}
