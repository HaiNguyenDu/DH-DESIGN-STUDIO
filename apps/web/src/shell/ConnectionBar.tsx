import { useEffect, useState } from 'react';
import { useConnection } from '../api/connection.js';
import { vi } from '../i18n/vi.js';
import { Icon } from './Icon.js';

/** Thanh mảnh khi mất kết nối với server. Dữ liệu cũ vẫn xem được; client tự thử lại và đếm ngược. */
export function ConnectionBar() {
  const { socket, status } = useConnection();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (status.state !== 'offline') return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [status]);

  if (status.state !== 'offline') return null;
  const seconds = Math.max(0, Math.ceil((status.retryAt - now) / 1000));
  return (
    <div className="conn-bar" role="status">
      <Icon name="wifi-off" />
      <span className="conn-bar__text">{vi.connection.offline}</span>
      <span className="conn-bar__retry mono">{vi.connection.retryIn(seconds)}</span>
      <button className="btn btn--ghost btn--sm" type="button" onClick={() => socket.retryNow()}>
        {vi.connection.retryNow}
      </button>
    </div>
  );
}
