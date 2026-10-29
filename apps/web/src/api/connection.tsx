import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ServerEvent } from '@studio/contract';
import { StudioSocket, type ConnectionStatus } from './socket.js';

interface ConnectionValue {
  socket: StudioSocket;
  status: ConnectionStatus;
}

const ConnectionContext = createContext<ConnectionValue | null>(null);

const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const socket = useMemo(() => new StudioSocket({ url: wsUrl() }), []);
  const [status, setStatus] = useState<ConnectionStatus>(socket.status);

  useEffect(() => {
    const off = socket.onStatus(setStatus);
    socket.start();
    return () => {
      off();
      socket.stop();
    };
  }, [socket]);

  const value = useMemo(() => ({ socket, status }), [socket, status]);
  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>;
}

export function useConnection(): ConnectionValue {
  const value = useContext(ConnectionContext);
  if (!value) throw new Error('useConnection phải nằm trong ConnectionProvider');
  return value;
}

/** Nhận sự kiện từ server; sau mỗi lần kết nối lại, `onReconnect` chạy để tải lại phần dữ liệu đã đổi. */
export function useServerEvents(onEvent: (event: ServerEvent) => void, onReconnect?: () => void): void {
  const { socket } = useConnection();
  useEffect(() => {
    const offEvent = socket.onEvent(onEvent);
    const offReconnect = onReconnect ? socket.onReconnect(onReconnect) : undefined;
    return () => {
      offEvent();
      offReconnect?.();
    };
  }, [socket, onEvent, onReconnect]);
}
