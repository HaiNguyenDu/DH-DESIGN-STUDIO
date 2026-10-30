import { describe, expect, it } from 'vitest';
import { RUNTIME_PROTOCOL_VERSION, RUNTIME_SOURCE, type RuntimeMessage } from '@studio/contract/runtime-messages';
import { forwardedInput, frameToWindow } from './forward.js';
import { zoomAt, type Camera } from './camera.js';
import { createCameraGestures, type InputHandlers } from './gestures.js';

const envelope = { source: RUNTIME_SOURCE, version: RUNTIME_PROTOCOL_VERSION, frame: 'S01', mode: 'inspect' } as const;
const modifiers = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
/** Iframe 412 rộng đặt ở (100, 50) trên màn hình, zoom 50%. */
const box = { left: 100, top: 50, width: 206, frameWidth: 412 };
const toWindow = (point: { x: number; y: number }) => frameToWindow(box, point);

describe('frameToWindow', () => {
  it('cộng vị trí iframe và nhân hệ số zoom', () => {
    expect(frameToWindow(box, { x: 0, y: 0 })).toEqual({ x: 100, y: 50 });
    expect(frameToWindow(box, { x: 200, y: 100 })).toEqual({ x: 200, y: 100 });
  });

  it('zoom 100%: chỉ dịch', () => {
    expect(frameToWindow({ left: 10, top: 20, width: 412, frameWidth: 412 }, { x: 5, y: 6 })).toEqual({ x: 15, y: 26 });
  });

  it('frame rộng 0 thì không chia cho 0', () => {
    expect(frameToWindow({ left: 10, top: 20, width: 0, frameWidth: 0 }, { x: 5, y: 6 })).toEqual({ x: 15, y: 26 });
  });
});

describe('forwardedInput', () => {
  it('wheel: đổi toạ độ sang cửa sổ cha, giữ delta và phím bổ trợ', () => {
    const message: RuntimeMessage = { ...envelope, type: 'wheel', deltaX: 1, deltaY: -8, deltaMode: 0, clientX: 200, clientY: 100, ...modifiers, ctrlKey: true };
    expect(forwardedInput(message, toWindow)).toEqual({
      kind: 'wheel',
      event: { deltaX: 1, deltaY: -8, deltaMode: 0, ctrlKey: true, metaKey: false, shiftKey: false, clientX: 200, clientY: 100 },
    });
  });

  it('gesture: giữ phase và scale, đổi toạ độ', () => {
    const message: RuntimeMessage = { ...envelope, type: 'gesture', phase: 'change', scale: 1.5, rotation: 0, clientX: 412, clientY: 0 };
    expect(forwardedInput(message, toWindow)).toEqual({ kind: 'gesture', phase: 'change', event: { scale: 1.5, clientX: 306, clientY: 50 } });
  });

  it('phím: down thành keydown, up thành keyup', () => {
    const down: RuntimeMessage = { ...envelope, type: 'key', phase: 'down', key: 'i', code: 'KeyI', repeat: false, ...modifiers };
    const up: RuntimeMessage = { ...down, phase: 'up' } as RuntimeMessage;
    expect(forwardedInput(down, toWindow)).toEqual({ kind: 'key', type: 'keydown', init: { key: 'i', code: 'KeyI', repeat: false, ...modifiers } });
    expect(forwardedInput(up, toWindow)).toMatchObject({ kind: 'key', type: 'keyup' });
  });

  it('tin khác không chuyển tiếp', () => {
    expect(forwardedInput({ ...envelope, type: 'ready' }, toWindow)).toBeNull();
    expect(forwardedInput({ ...envelope, type: 'hover', target: null }, toWindow)).toBeNull();
  });
});

describe('cử chỉ chuyển tiếp đi vào camera như sự kiện trên canvas', () => {
  /** Canvas đặt ở (40, 10) trên cửa sổ. */
  const setup = (initial: Camera = { x: 0, y: 0, z: 1 }) => {
    let camera = initial;
    const pinches: string[] = [];
    const handlers: InputHandlers = { get: () => camera, set: (next) => void (camera = next), origin: () => ({ x: 40, y: 10 }), pageHeight: () => 800 };
    return { gestures: createCameraGestures(handlers, (phase) => pinches.push(phase)), camera: () => camera, pinches };
  };

  it('wheel + Control zoom quanh con trỏ (toạ độ cửa sổ trừ gốc canvas)', () => {
    const { gestures, camera } = setup();
    const input = forwardedInput({ ...envelope, type: 'wheel', deltaX: 0, deltaY: -20, deltaMode: 0, clientX: 412, clientY: 200, ...modifiers, ctrlKey: true }, toWindow);
    if (input?.kind !== 'wheel') throw new Error('phải là wheel');
    gestures.wheel(input.event);
    // clientX 412 → cửa sổ 306, trong canvas 266; clientY 200 → 150, trong canvas 140.
    const expected = zoomAt({ x: 0, y: 0, z: 1 }, { x: 266, y: 140 }, Math.exp(0.2));
    expect(camera().z).toBeCloseTo(expected.z, 10);
    expect(camera().x).toBeCloseTo(expected.x, 10);
    expect(camera().y).toBeCloseTo(expected.y, 10);
  });

  it('wheel thường pan canvas', () => {
    const { gestures, camera } = setup();
    gestures.wheel({ deltaX: 5, deltaY: 30, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, clientX: 0, clientY: 0 });
    expect(camera()).toEqual({ x: -5, y: -30, z: 1 });
  });

  it('gesturestart rồi gesturechange đổi zoom theo scale quanh điểm bắt đầu; gestureend dừng', () => {
    const { gestures, camera, pinches } = setup();
    gestures.gesture('start', { scale: 1, clientX: 140, clientY: 110 });
    gestures.gesture('change', { scale: 2, clientX: 140, clientY: 110 });
    expect(camera().z).toBe(2);
    expect(camera().x).toBe(-100);
    expect(camera().y).toBe(-100);
    gestures.gesture('end', { scale: 2, clientX: 140, clientY: 110 });
    gestures.gesture('change', { scale: 4, clientX: 140, clientY: 110 });
    expect(camera().z).toBe(2);
    expect(pinches).toEqual(['start', 'change', 'end', 'change']);
  });

  it('wheel Control báo là một sự kiện của cú chụm, wheel thường thì không', () => {
    const { gestures, pinches } = setup();
    const base = { deltaX: 0, deltaY: 1, deltaMode: 0, metaKey: false, shiftKey: false, clientX: 0, clientY: 0 };
    gestures.wheel({ ...base, ctrlKey: false });
    expect(pinches).toEqual([]);
    gestures.wheel({ ...base, ctrlKey: true });
    expect(pinches).toEqual(['change']);
  });
});
