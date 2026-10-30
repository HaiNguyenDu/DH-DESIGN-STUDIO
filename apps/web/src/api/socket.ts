import type { ServerEvent, ViewportVisible } from '@studio/contract';

export const BACKOFF_MIN_MS = 500;
export const BACKOFF_MAX_MS = 8000;

/** Lùi dần 0.5 s → 8 s (docs/04 mục 5.4): 0.5, 1, 2, 4, 8, 8, ... */
export const backoffDelay = (attempt: number): number => Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** attempt);

export type ConnectionStatus = { state: 'connecting' } | { state: 'online' } | { state: 'offline'; retryAt: number };

type Listener<T> = (value: T) => void;

export interface SocketLike {
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  send(data: string): void;
  close(): void;
}

export interface SocketOptions {
  url: string;
  create?: (url: string) => SocketLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  now?: () => number;
}

/** Client WS tự kết nối lại. Mỗi lần kết nối lại xong, `onReconnect` được gọi để tải lại dữ liệu đã đổi trong lúc mất kết nối. */
export class StudioSocket {
  readonly #options: Required<SocketOptions>;
  readonly #events = new Set<Listener<ServerEvent>>();
  readonly #statuses = new Set<Listener<ConnectionStatus>>();
  readonly #reconnects = new Set<() => void>();
  #socket: SocketLike | undefined;
  #timer: unknown;
  #attempt = 0;
  #everOnline = false;
  #closed = false;
  #lastViewport: ViewportVisible | undefined;
  status: ConnectionStatus = { state: 'connecting' };

  constructor(options: SocketOptions) {
    this.#options = {
      create: (url) => new WebSocket(url) as unknown as SocketLike,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
      now: () => Date.now(),
      ...options,
    };
  }

  start(): void {
    this.#closed = false;
    this.#connect();
  }

  stop(): void {
    this.#closed = true;
    this.#options.clearTimer(this.#timer);
    const socket = this.#socket;
    this.#socket = undefined;
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
  }

  /** Thử lại ngay, bỏ qua thời gian chờ còn lại. */
  retryNow(): void {
    if (this.#closed || this.status.state === 'online') return;
    this.#options.clearTimer(this.#timer);
    this.#connect();
  }

  send(event: 'viewport.visible', data: ViewportVisible): void {
    this.#lastViewport = data;
    this.#socket?.send(JSON.stringify({ event, data }));
  }

  onEvent(listener: Listener<ServerEvent>): () => void {
    this.#events.add(listener);
    return () => this.#events.delete(listener);
  }

  onStatus(listener: Listener<ConnectionStatus>): () => void {
    this.#statuses.add(listener);
    return () => this.#statuses.delete(listener);
  }

  onReconnect(listener: () => void): () => void {
    this.#reconnects.add(listener);
    return () => this.#reconnects.delete(listener);
  }

  #setStatus(status: ConnectionStatus): void {
    this.status = status;
    for (const listener of this.#statuses) listener(status);
  }

  #connect(): void {
    const socket = this.#options.create(this.#options.url);
    this.#socket = socket;
    socket.onopen = () => {
      const reconnected = this.#everOnline;
      this.#everOnline = true;
      this.#attempt = 0;
      this.#setStatus({ state: 'online' });
      if (this.#lastViewport) socket.send(JSON.stringify({ event: 'viewport.visible', data: this.#lastViewport }));
      if (reconnected) for (const listener of this.#reconnects) listener();
    };
    socket.onmessage = (message) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(message.data));
      } catch {
        return;
      }
      if (typeof parsed !== 'object' || parsed === null || typeof (parsed as { event?: unknown }).event !== 'string') return;
      for (const listener of this.#events) listener(parsed as ServerEvent);
    };
    socket.onclose = () => {
      if (this.#closed || this.#socket !== socket) return;
      const delay = backoffDelay(this.#attempt);
      this.#attempt += 1;
      this.#setStatus({ state: 'offline', retryAt: this.#options.now() + delay });
      this.#timer = this.#options.setTimer(() => this.#connect(), delay);
    };
  }
}
