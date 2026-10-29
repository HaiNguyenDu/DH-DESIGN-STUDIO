import { describe, expect, it } from 'vitest';
import { CameraStore, SETTLE_MS, type Scheduler } from './camera-store.js';

/** Bộ hẹn giờ giả: rAF chạy khi gọi `frame()`, timer chạy khi `advance` đủ thời gian. */
function fakeScheduler() {
  const frames: Array<() => void> = [];
  let now = 0;
  let nextId = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const scheduler: Scheduler = {
    raf: (fn) => frames.push(fn),
    setTimer: (fn, ms) => {
      nextId += 1;
      timers.set(nextId, { at: now + ms, fn });
      return nextId;
    },
    clearTimer: (id) => timers.delete(id as number),
  };
  return {
    scheduler,
    frame: () => frames.splice(0).forEach((fn) => fn()),
    advance: (ms: number) => {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.fn();
        }
      }
    },
    pendingFrames: () => frames.length,
  };
}

describe('CameraStore', () => {
  it('gộp nhiều lần set trong một khung hình thành một lần gọi onFrame với camera mới nhất', () => {
    const fake = fakeScheduler();
    const store = new CameraStore({ x: 0, y: 0, z: 1 }, fake.scheduler);
    const seen: number[] = [];
    store.onFrame((camera) => seen.push(camera.x));
    store.set({ x: 1, y: 0, z: 1 });
    store.set({ x: 2, y: 0, z: 1 });
    store.set({ x: 3, y: 0, z: 1 });
    expect(fake.pendingFrames()).toBe(1);
    fake.frame();
    expect(seen).toEqual([3]);
    expect(store.camera.x).toBe(3);
  });

  it('chỉ báo đứng yên (onSettle) sau SETTLE_MS không có thay đổi, và mỗi lần đổi làm lại đồng hồ', () => {
    const fake = fakeScheduler();
    const store = new CameraStore({ x: 0, y: 0, z: 1 }, fake.scheduler);
    let settled = 0;
    store.onSettle(() => (settled += 1));
    store.set({ x: 1, y: 0, z: 1 });
    fake.frame();
    fake.advance(SETTLE_MS - 10);
    store.set({ x: 2, y: 0, z: 1 });
    fake.frame();
    fake.advance(SETTLE_MS - 10);
    expect(settled).toBe(0);
    fake.advance(10);
    expect(settled).toBe(1);
  });

  it('báo bắt đầu và kết thúc chuyển động (để bật rồi bỏ will-change)', () => {
    const fake = fakeScheduler();
    const store = new CameraStore({ x: 0, y: 0, z: 1 }, fake.scheduler);
    const states: boolean[] = [];
    store.onMotion((moving) => states.push(moving));
    store.set({ x: 5, y: 0, z: 1 });
    store.set({ x: 6, y: 0, z: 1 });
    expect(states).toEqual([true]);
    fake.frame();
    fake.advance(SETTLE_MS);
    expect(states).toEqual([true, false]);
    expect(store.moving).toBe(false);
  });
});
