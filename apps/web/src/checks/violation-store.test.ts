import { describe, expect, it } from 'vitest';
import { appMessage, RUNTIME_PROTOCOL_VERSION, RUNTIME_SOURCE, type AppMessage, type RuntimeMessage } from '@studio/contract/runtime-messages';
import { ViolationStore } from './violation-store.js';

const resolved = (frame: string, byNode: { x: number; y: number; width: number; height: number } | null, id = 'violation'): RuntimeMessage => ({
  source: RUNTIME_SOURCE,
  version: RUNTIME_PROTOCOL_VERSION,
  frame,
  mode: 'view',
  type: 'anchors-resolved',
  results: [{ id, byNode, byText: null }],
});

const setup = () => {
  const store = new ViolationStore();
  const sent: AppMessage[] = [];
  store.attach('S07', (message) => sent.push(message));
  return { store, sent };
};

describe('ViolationStore', () => {
  it('chưa hỏi runtime khi iframe chưa ready, hỏi ngay khi ready', () => {
    const { store, sent } = setup();
    store.track({ frame: 'S07', node: 'S07.timer' });
    expect(sent).toEqual([]);
    store.refresh('S07');
    expect(sent).toEqual([appMessage('resolve-anchors', { anchors: [{ id: 'violation', node: 'S07.timer' }] })]);
  });

  it('nhận hộp của runtime', () => {
    const { store } = setup();
    store.refresh('S07');
    store.track({ frame: 'S07', node: 'S07.timer' });
    store.receive('S07', resolved('S07', { x: 10, y: 20, width: 30, height: 40 }));
    expect(store.state?.rect).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });

  it('bỏ kết quả của câu hỏi khác, của frame khác và khi không còn theo dõi', () => {
    const { store } = setup();
    store.refresh('S07');
    store.track({ frame: 'S07', node: 'S07.timer' });
    store.receive('S07', resolved('S07', { x: 1, y: 1, width: 1, height: 1 }, 'khác'));
    store.receive('S09', resolved('S09', { x: 1, y: 1, width: 1, height: 1 }));
    expect(store.state?.rect).toBeNull();
    store.track(null);
    store.receive('S07', resolved('S07', { x: 1, y: 1, width: 1, height: 1 }));
    expect(store.state).toBeNull();
  });

  it('iframe nạp lại thì bỏ hộp cũ và hỏi lại khi ready', () => {
    const { store, sent } = setup();
    store.refresh('S07');
    store.track({ frame: 'S07', node: 'S07.timer' });
    store.receive('S07', resolved('S07', { x: 1, y: 2, width: 3, height: 4 }));
    store.suspend('S07');
    expect(store.state?.rect).toBeNull();
    store.refresh('S07');
    expect(sent).toHaveLength(2);
  });

  it('đổi theme thì hỏi lại đúng frame đang theo dõi', () => {
    const { store, sent } = setup();
    store.refresh('S07');
    store.track({ frame: 'S07', node: 'S07.timer' });
    store.requery('S09');
    expect(sent).toHaveLength(1);
    store.requery('S07');
    expect(sent).toHaveLength(2);
  });

  it('theo dõi lại đúng phần tử đó thì không đặt lại hộp', () => {
    const { store, sent } = setup();
    store.refresh('S07');
    store.track({ frame: 'S07', node: 'S07.timer' });
    store.receive('S07', resolved('S07', { x: 1, y: 2, width: 3, height: 4 }));
    store.track({ frame: 'S07', node: 'S07.timer' });
    expect(store.state?.rect).not.toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('gỡ iframe thì không gửi nữa', () => {
    const store = new ViolationStore();
    const sent: AppMessage[] = [];
    const detach = store.attach('S07', (message) => sent.push(message));
    store.refresh('S07');
    detach();
    store.track({ frame: 'S07', node: 'S07.timer' });
    expect(sent).toEqual([]);
  });
});
