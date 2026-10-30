import { describe, expect, it, vi } from 'vitest';
import type { Comment, CommentPin, CommentsResponse } from '@studio/contract';
import type { AppMessage, RuntimeMessage } from '@studio/contract/runtime-messages';
import { CommentStore } from './comment-store.js';

const human = { kind: 'human', name: 'Hải' } as const;

const make = (id: string, patch: Partial<Comment> = {}): Comment => ({
  schemaVersion: 1,
  id,
  project: 'ws/p',
  frame: 'S07',
  frameVersion: 'aaaaaaa',
  anchor: { node: 'S07.next', offset: { x: 0.5, y: 0.5 }, framePoint: { x: 10, y: 20 } },
  status: 'open',
  createdBy: human,
  createdAt: '2026-10-29T10:00:00.000Z',
  messages: [{ id: `${id}m`, author: human, body: 'x', at: '2026-10-29T10:00:00.000Z' }],
  ...patch,
});

const pin = (x: number, y: number, extra: Partial<CommentPin> = {}): CommentPin => ({ point: { x, y }, via: 'node', changed: false, pending: false, ...extra });
const response = (comments: Comment[], pins: Record<string, CommentPin>): CommentsResponse => ({ comments, pins });

const resolved = (frame: string, results: Array<{ id: string; byNode: { x: number; y: number; width: number; height: number } | null; byText?: { x: number; y: number; width: number; height: number } | null }>): RuntimeMessage => ({
  source: 'studio-runtime',
  version: 1,
  frame,
  mode: 'comment',
  type: 'anchors-resolved',
  results: results.map((result) => ({ byText: null, ...result })),
});

const setup = () => {
  const store = new CommentStore();
  const posted: AppMessage[] = [];
  const detach = store.attach('S07', (message) => posted.push(message));
  return { store, posted, detach };
};

describe('CommentStore', () => {
  it('nạp danh sách: ghim lấy vị trí của server, đánh số theo createdAt', () => {
    const { store } = setup();
    const a = make('A', { createdAt: '2026-10-29T09:00:00.000Z' });
    const b = make('B');
    store.setData(response([b, a], { A: pin(1, 2), B: pin(3, 4, { changed: true, via: 'point' }) }));
    expect(store.state.loaded).toBe(true);
    expect(store.state.pins['A']).toEqual({ point: { x: 1, y: 2 }, changed: false, pending: false });
    expect(store.state.pins['B']?.changed).toBe(true);
    expect(store.state.numbers.get('A')).toBe(1);
    expect(store.state.numbers.get('B')).toBe(2);
  });

  it('vị trí tạm (pending) không đè vị trí đã tính', () => {
    const { store } = setup();
    const a = make('A');
    store.setData(response([a], { A: pin(100, 200) }));
    store.setData(response([a], { A: pin(10, 20, { via: 'point', pending: true }) }));
    expect(store.state.pins['A']?.point).toEqual({ x: 100, y: 200 });
    store.setData(response([a], { A: pin(110, 210) }));
    expect(store.state.pins['A']?.point).toEqual({ x: 110, y: 210 });
  });

  it('chưa có vị trí nào thì dùng framePoint, đánh dấu pending', () => {
    const { store } = setup();
    store.upsert(make('A'));
    expect(store.state.pins['A']).toEqual({ point: { x: 10, y: 20 }, changed: false, pending: true });
  });

  it('iframe đã ready: hỏi giải neo của mọi comment trong frame, một lần cho một danh sách neo', () => {
    const { store, posted } = setup();
    store.setData(response([make('A'), make('B', { frame: 'S08' })], { A: pin(1, 1), B: pin(1, 1) }));
    expect(posted).toEqual([]);
    store.refresh('S07');
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ type: 'resolve-anchors', anchors: [{ id: 'A', node: 'S07.next' }] });
    store.setData(response([make('A'), make('B', { frame: 'S08' })], { A: pin(1, 1), B: pin(1, 1) }));
    expect(posted).toHaveLength(1);
    store.upsert(make('C'));
    expect(posted).toHaveLength(2);
    store.refresh('S07');
    expect(posted).toHaveLength(3);
  });

  it('iframe đang nạp lại (suspend) thì không hỏi, đến khi ready', () => {
    const { store, posted } = setup();
    store.refresh('S07');
    store.suspend('S07');
    store.upsert(make('A'));
    expect(posted).toHaveLength(0);
    store.refresh('S07');
    expect(posted).toHaveLength(1);
  });

  it('kết quả của iframe được ưu tiên hơn vị trí server, theo offset trong hộp mới', () => {
    const { store } = setup();
    store.setData(response([make('A')], { A: pin(1, 2) }));
    store.receive('S07', resolved('S07', [{ id: 'A', byNode: { x: 100, y: 200, width: 80, height: 40 } }]));
    expect(store.state.pins['A']).toEqual({ point: { x: 140, y: 220 }, changed: false, pending: false });
  });

  it('iframe không tìm thấy node và chữ: ghim ở framePoint, phần tử đã đổi', () => {
    const { store } = setup();
    store.setData(response([make('A')], { A: pin(1, 2) }));
    store.receive('S07', resolved('S07', [{ id: 'A', byNode: null }]));
    expect(store.state.pins['A']).toEqual({ point: { x: 10, y: 20 }, changed: true, pending: false });
  });

  it('tìm theo chữ khi node đã mất', () => {
    const { store } = setup();
    const anchor = { node: 'S07.old', offset: { x: 0, y: 0 }, framePoint: { x: 10, y: 20 }, textQuote: 'Câu tiếp' };
    store.setData(response([make('A', { anchor })], { A: pin(1, 2) }));
    store.receive('S07', resolved('S07', [{ id: 'A', byNode: null, byText: { x: 5, y: 6, width: 10, height: 10 } }]));
    expect(store.state.pins['A']).toEqual({ point: { x: 5, y: 6 }, changed: false, pending: false });
  });

  it('bỏ qua kết quả của comment thuộc frame khác hoặc không có, và tin khác loại', () => {
    const { store } = setup();
    store.setData(response([make('A', { frame: 'S08' })], { A: pin(1, 2) }));
    store.receive('S07', resolved('S07', [{ id: 'A', byNode: { x: 9, y: 9, width: 1, height: 1 } }, { id: 'ZZ', byNode: null }]));
    expect(store.state.pins['A']?.point).toEqual({ x: 1, y: 2 });
    store.receive('S07', { source: 'studio-runtime', version: 1, frame: 'S07', mode: 'comment', type: 'ready' });
    expect(store.state.pins['A']?.point).toEqual({ x: 1, y: 2 });
  });

  it('gỡ iframe thì ghim về vị trí của server', () => {
    const { store, detach } = setup();
    store.setData(response([make('A')], { A: pin(1, 2) }));
    store.receive('S07', resolved('S07', [{ id: 'A', byNode: { x: 100, y: 200, width: 80, height: 40 } }]));
    expect(store.state.pins['A']?.point).toEqual({ x: 140, y: 220 });
    detach();
    expect(store.state.pins['A']?.point).toEqual({ x: 1, y: 2 });
  });

  it('tin sau khi gỡ iframe bị bỏ', () => {
    const { store, detach } = setup();
    store.setData(response([make('A')], { A: pin(1, 2) }));
    detach();
    store.receive('S07', resolved('S07', [{ id: 'A', byNode: { x: 100, y: 200, width: 80, height: 40 } }]));
    expect(store.state.pins['A']?.point).toEqual({ x: 1, y: 2 });
  });

  it('upsert thay comment cũ theo id và báo người nghe', () => {
    const { store } = setup();
    const listener = vi.fn();
    store.subscribe(listener);
    store.setData(response([make('A')], { A: pin(1, 2) }));
    store.upsert(make('A', { status: 'fixed' }));
    expect(store.state.comments).toHaveLength(1);
    expect(store.state.comments[0]?.status).toBe('fixed');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('đếm góp ý mở của frame', () => {
    const { store } = setup();
    store.setData(response([make('A'), make('B', { status: 'fixed' }), make('C', { frame: 'S08' })], {}));
    expect(store.openCount('S07')).toBe(1);
    expect(store.openCount('S08')).toBe(1);
    expect(store.openCount('S09')).toBe(0);
  });
});
