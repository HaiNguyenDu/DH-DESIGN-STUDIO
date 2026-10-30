import { describe, expect, it } from 'vitest';
import { PinchShield, SHIELD_IDLE_MS } from './shield.js';

/** Đồng hồ giả: `advance` chạy các hẹn giờ tới hạn. */
function clock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (id: unknown) => void timers.delete(id as number),
    advance(ms: number) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.fn();
        }
      }
    },
  };
}

const setup = () => {
  const time = clock();
  const log: boolean[] = [];
  return { time, log, shield: new PinchShield((active) => log.push(active), time) };
};

describe('PinchShield', () => {
  it('bật ở sự kiện đầu của cú chụm, tắt ở gestureend', () => {
    const { shield, log } = setup();
    shield.pinch('start');
    shield.pinch('change');
    expect(shield.active).toBe(true);
    shield.pinch('end');
    expect(shield.active).toBe(false);
    expect(log).toEqual([true, false]);
  });

  it('tắt sau 200 ms không có sự kiện', () => {
    const { shield, time } = setup();
    shield.pinch('change');
    time.advance(SHIELD_IDLE_MS - 1);
    expect(shield.active).toBe(true);
    time.advance(1);
    expect(shield.active).toBe(false);
  });

  it('mỗi sự kiện đẩy hạn 200 ms ra xa hơn', () => {
    const { shield, time, log } = setup();
    shield.pinch('change');
    time.advance(150);
    shield.pinch('change');
    time.advance(150);
    expect(shield.active).toBe(true);
    time.advance(50);
    expect(shield.active).toBe(false);
    expect(log).toEqual([true, false]);
  });

  it('gestureend khi chưa bật không làm gì', () => {
    const { shield, log } = setup();
    shield.pinch('end');
    expect(log).toEqual([]);
  });

  it('dispose huỷ hẹn giờ', () => {
    const { shield, time, log } = setup();
    shield.pinch('start');
    shield.dispose();
    time.advance(1000);
    expect(log).toEqual([true]);
  });
});
