interface QrCodeProps {
  /** Link encoded in the QR. */
  value: string;
  /** QR SVG from the server (lean-qr): black on white with its quiet zone, in every theme. */
  svg: string;
  label: string;
  size?: number;
}

export function QrCode({ value, svg, label, size = 176 }: QrCodeProps) {
  return (
    <span className="qr">
      <img
        className="qr__img"
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
        width={size}
        height={size}
        alt={label}
        data-value={value}
      />
    </span>
  );
}
