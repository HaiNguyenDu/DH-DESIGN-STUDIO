import { describe, expect, it } from 'vitest';
import { escapeAction, modeForKey, shouldFlyToFrame } from './modes.js';

const key = (code: string, extra: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...extra });

describe('modeForKey', () => {
  it('V, I, C chuyển Xem, Inspect, Góp ý', () => {
    expect(modeForKey(key('KeyV'))).toBe('view');
    expect(modeForKey(key('KeyI'))).toBe('inspect');
    expect(modeForKey(key('KeyC'))).toBe('comment');
  });

  it('kèm phím bổ trợ thì bỏ qua (⌘C là chép)', () => {
    expect(modeForKey(key('KeyC', { metaKey: true }))).toBeNull();
    expect(modeForKey(key('KeyC', { ctrlKey: true }))).toBeNull();
    expect(modeForKey(key('KeyI', { altKey: true }))).toBeNull();
    expect(modeForKey(key('KeyV', { shiftKey: true }))).toBeNull();
  });

  it('phím khác bỏ qua', () => {
    expect(modeForKey(key('KeyN'))).toBeNull();
  });
});

describe('escapeAction (AC11)', () => {
  it('thứ tự: ô soạn hoặc popover, phần tử, chế độ Xem, frame', () => {
    const all = { mode: 'comment' as const, popover: true, node: true, frame: true };
    expect(escapeAction(all)).toBe('close-popover');
    expect(escapeAction({ ...all, popover: false })).toBe('clear-node');
    expect(escapeAction({ ...all, popover: false, node: false })).toBe('to-view');
    expect(escapeAction({ ...all, popover: false, node: false, mode: 'view' })).toBe('clear-frame');
  });

  it('không còn gì để bỏ thì không làm gì', () => {
    expect(escapeAction({ mode: 'view', frame: false })).toBeNull();
  });

  it('Inspect không có phần tử chọn thì về chế độ Xem, frame vẫn chọn', () => {
    expect(escapeAction({ mode: 'inspect', frame: true })).toBe('to-view');
  });
});

describe('shouldFlyToFrame', () => {
  it('chỉ ở Inspect và Góp ý, với frame đang là ảnh', () => {
    expect(shouldFlyToFrame('inspect', 'image')).toBe(true);
    expect(shouldFlyToFrame('comment', 'image')).toBe(true);
    expect(shouldFlyToFrame('view', 'image')).toBe(false);
    expect(shouldFlyToFrame('inspect', 'live')).toBe(false);
    expect(shouldFlyToFrame('inspect', 'placeholder')).toBe(false);
    expect(shouldFlyToFrame('inspect', undefined)).toBe(false);
  });
});
