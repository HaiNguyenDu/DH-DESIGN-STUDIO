import type { ServerEvent } from '@studio/contract';
import { describe, expect, it } from 'vitest';
import { BACKOFF_MAX_MS, BACKOFF_MIN_MS, StudioSocket, backoffDelay, type SocketLike } from './socket.js';

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  close() {}
}

function setup() {
  const sockets: FakeSocket[] = [];
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  const socket = new StudioSocket({
    url: 'ws://x/ws',
    create: () => {
      const created = new FakeSocket();
      sockets.push(created);
      return created;
    },
    setTimer: (fn, ms) => timers.push({ fn, ms, cleared: false }) - 1,
    clearTimer: (id) => {
      const timer = timers[id as number];
      if (timer) timer.cleared = true;
    },
    now: () => 1000,
  });
  return { socket, sockets, timers };
}

describe('backoffDelay', () => {
  it('lùi dần 0,5 s → 8 s rồi giữ ở 8 s', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(backoffDelay)).toEqual([500, 1000, 2000, 4000, 8000, 8000, 8000]);
    expect(backoffDelay(0)).toBe(BACKOFF_MIN_MS);
    expect(backoffDelay(50)).toBe(BACKOFF_MAX_MS);
  });
});

describe('StudioSocket', () => {
  it('mất kết nối thì báo offline kèm giờ thử lại, hết giờ thì tự nối lại; nối được thì online và đặt lại lùi dần', () => {
    const { socket, sockets, timers } = setup();
    const states: string[] = [];
    socket.onStatus((status) => states.push(status.state));
    socket.start();
    sockets[0]?.onopen?.();
    sockets[0]?.onclose?.();
    expect(socket.status).toEqual({ state: 'offline', retryAt: 1500 });
    expect(timers[0]?.ms).toBe(500);
    timers[0]?.fn();
    expect(sockets).toHaveLength(2);
    sockets[1]?.onclose?.();
    expect(timers[1]?.ms).toBe(1000);
    timers[1]?.fn();
    sockets[2]?.onopen?.();
    sockets[2]?.onclose?.();
    expect(timers[2]?.ms).toBe(500);
    expect(states).toEqual(['online', 'offline', 'offline', 'online', 'offline']);
  });

  it('chỉ gọi onReconnect khi nối lại sau khi từng online; gửi lại viewport vừa báo', () => {
    const { socket, sockets, timers } = setup();
    let reconnects = 0;
    socket.onReconnect(() => (reconnects += 1));
    socket.start();
    sockets[0]?.onopen?.();
    expect(reconnects).toBe(0);
    socket.send('viewport.visible', { frames: ['S01'] });
    sockets[0]?.onclose?.();
    timers[0]?.fn();
    sockets[1]?.onopen?.();
    expect(reconnects).toBe(1);
    expect(JSON.parse(sockets[1]?.sent[0] ?? '{}')).toEqual({ event: 'viewport.visible', data: { frames: ['S01'] } });
  });

  it('thử lại ngay bỏ qua thời gian chờ', () => {
    const { socket, sockets, timers } = setup();
    socket.start();
    sockets[0]?.onclose?.();
    socket.retryNow();
    expect(timers[0]?.cleared).toBe(true);
    expect(sockets).toHaveLength(2);
  });

  it('bỏ qua tin không phải JSON hoặc không có event; chuyển tiếp tin hợp lệ', () => {
    const { socket, sockets } = setup();
    const received: ServerEvent[] = [];
    socket.onEvent((event) => received.push(event));
    socket.start();
    sockets[0]?.onmessage?.({ data: 'không phải json' });
    sockets[0]?.onmessage?.({ data: JSON.stringify({ data: {} }) });
    sockets[0]?.onmessage?.({ data: JSON.stringify({ event: 'project.created', data: { project: 'a/b', name: 'B' } }) });
    expect(received).toEqual([{ event: 'project.created', data: { project: 'a/b', name: 'B' } }]);
  });
});
