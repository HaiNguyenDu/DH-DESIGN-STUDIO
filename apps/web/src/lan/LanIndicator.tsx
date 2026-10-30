import { Wifi } from 'lucide-react';
import { useId } from 'react';
import { vi } from '../i18n/vi.js';
import { formatHm, formatHms } from './useLanSession.js';

interface LanIndicatorProps {
  remaining: number;
  onOpen(): void;
}

/** Top bar pill shown while LAN viewing is on; reopens the LAN dialog. */
export function LanIndicator({ remaining, onOpen }: LanIndicatorProps) {
  const tipId = useId();
  const label = vi.lan.indicator(formatHm(remaining));
  return (
    <button
      className="lan-ind has-tip"
      type="button"
      aria-label={label}
      aria-describedby={tipId}
      onClick={onOpen}
    >
      <Wifi className="icon icon--12" aria-hidden />
      <span className="mono">{label}</span>
      <span className="tooltip" role="tooltip" id={tipId}>
        {vi.lan.indicatorTip(formatHms(remaining))}
      </span>
    </button>
  );
}
