import { describe, expect, it, vi } from 'vitest';
import type { AppMessage, NodeInfo, RuntimeMessage } from '@studio/contract/runtime-messages';
import { InspectStore } from './inspect-store.js';

const rect = (x: number) => ({ x, y: 0, width: 10, height: 10 });
const envelope = { source: 'studio-runtime', version: 1, frame: 'S07', mode: 'inspect' } as const;
const hover = (node: string | null, x = 0): RuntimeMessage => ({ ...envelope, type: 'hover', target: node ? { node, rect: rect(x) } : null });
const info = (node: string): NodeInfo => ({ node, rect: rect(0), tag: 'div', text: '', style: { values: {}, tokens: {} } });
const select = (node: string | null, type: 'select' | 'inspect' = 'select'): RuntimeMessage => ({ ...envelope, type, target: node ? info(node) : null });

const setup = () => {
  const store = new InspectStore();
  const posted: Array<[string, AppMessage]> = [];
  const off = ['S07', 'S08'].map((frame) => store.attach(frame, (message) => posted.push([frame, message])));
  store.setActive(true);
  return { store, posted, off };
};

describe('InspectStore', () => {
  it('ngoài chế độ Inspect thì bỏ hover và chọn', () => {
    const store = new InspectStore();
    store.receive('S07', hover('S07.optionA'));
    store.receive('S07', select('S07.optionA'));
    expect(store.state).toMatchObject({ hover: null, selected: null });
  });

  it('hover rồi rời: ghi nhận hộp, null thì xoá', () => {
    const { store } = setup();
    store.receive('S07', hover('S07.optionA'));
    expect(store.state.hover).toMatchObject({ frame: 'S07', target: { node: 'S07.optionA' } });
    store.receive('S07', hover(null));
    expect(store.state.hover).toBeNull();
  });

  it('hover trùng nội dung không tạo trạng thái mới (không vẽ lại)', () => {
    const { store } = setup();
    store.receive('S07', hover('S07.optionA'));
    const before = store.state;
    const listener = vi.fn();
    store.subscribe(listener);
    store.receive('S07', hover('S07.optionA'));
    expect(store.state).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('con trỏ sang frame khác: tin rời của frame cũ đến sau không xoá hover của frame mới', () => {
    const { store } = setup();
    store.receive('S07', hover('S07.optionA'));
    store.receive('S08', hover('S08.title'));
    store.receive('S07', hover(null));
    expect(store.state.hover).toMatchObject({ frame: 'S08' });
  });

  it('select và inspect đều cập nhật phần tử đang chọn; bấm vào chỗ không có node thì bỏ chọn', () => {
    const { store } = setup();
    store.receive('S07', select('S07.optionAText'));
    expect(store.state.selected?.info.node).toBe('S07.optionAText');
    store.receive('S07', select('S07.optionA', 'inspect'));
    expect(store.state.selected?.info.node).toBe('S07.optionA');
    store.receive('S07', select(null));
    expect(store.state.selected).toBeNull();
  });

  it('selectRelative gửi tin cho đúng iframe của phần tử đang chọn', () => {
    const { store, posted } = setup();
    store.receive('S08', select('S08.title'));
    store.selectRelative('parent');
    store.selectRelative('child');
    expect(posted).toEqual([
      ['S08', expect.objectContaining({ type: 'select-relative', from: 'S08.title', direction: 'parent' })],
      ['S08', expect.objectContaining({ type: 'select-relative', from: 'S08.title', direction: 'child' })],
    ]);
  });

  it('không chọn gì thì mũi tên không gửi gì', () => {
    const { store, posted } = setup();
    store.selectRelative('parent');
    expect(posted).toEqual([]);
  });

  it('refresh hỏi lại đúng node đang chọn, chỉ khi frame trùng', () => {
    const { store, posted } = setup();
    store.receive('S07', select('S07.optionA'));
    store.refresh('S08');
    store.refresh('S07');
    expect(posted).toEqual([['S07', expect.objectContaining({ type: 'inspect-node', node: 'S07.optionA' })]]);
  });

  it('clear xoá hover, chọn và báo mọi runtime bỏ phần đang giữ', () => {
    const { store, posted } = setup();
    store.receive('S07', select('S07.optionA'));
    store.receive('S07', hover('S07.optionB'));
    posted.length = 0;
    store.clear();
    expect(store.state).toMatchObject({ hover: null, selected: null });
    expect(posted.map(([frame, message]) => [frame, message.type])).toEqual([['S07', 'clear'], ['S08', 'clear']]);
  });

  it('tắt chế độ Inspect: xoá hết và thôi đo', () => {
    const { store } = setup();
    store.receive('S07', select('S07.optionA'));
    store.setMeasuring(true);
    store.setActive(false);
    expect(store.state).toEqual({ hover: null, selected: null, measuring: false });
  });

  it('gỡ iframe thì bỏ chọn thuộc frame đó', () => {
    const { store, off } = setup();
    store.receive('S07', select('S07.optionA'));
    off[0]?.();
    expect(store.state.selected).toBeNull();
  });
});
