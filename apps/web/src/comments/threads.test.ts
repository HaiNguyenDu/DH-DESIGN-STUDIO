import { describe, expect, it } from 'vitest';
import type { Comment } from '@studio/contract';
import { authorKey, authorOptions, countThreads, DEFAULT_FILTER, filterThreads, numberPins, pinVisible, reasonOf, visibleMessages } from './threads.js';

let serial = 0;
const make = (patch: Partial<Comment> & { by?: Comment['createdBy'] }): Comment => {
  serial += 1;
  const { by, ...rest } = patch;
  const author = by ?? { kind: 'human', name: 'Hải' };
  return {
    schemaVersion: 1,
    id: `01J00000000000000000000${String(serial).padStart(3, '0')}`,
    project: 'ws/p',
    frame: 'S07',
    frameVersion: 'aaaaaaa',
    anchor: { node: 'S07.next', offset: { x: 0.5, y: 0.5 }, framePoint: { x: 1, y: 1 } },
    status: 'open',
    createdBy: author,
    createdAt: `2026-10-29T0${serial % 10}:00:00.000Z`,
    messages: [{ id: `01J10000000000000000000${String(serial).padStart(3, '0')}`, author, body: 'x', at: '2026-10-29T00:00:00.000Z' }],
    ...rest,
  } as Comment;
};

describe('numberPins', () => {
  it('đánh số theo createdAt trong từng frame, mọi trạng thái đều có số', () => {
    const a = make({ frame: 'S07', createdAt: '2026-10-29T10:00:00.000Z' });
    const b = make({ frame: 'S07', createdAt: '2026-10-29T09:00:00.000Z', status: 'closed' });
    const c = make({ frame: 'S08', createdAt: '2026-10-29T11:00:00.000Z' });
    const numbers = numberPins([a, b, c]);
    expect(numbers.get(b.id)).toBe(1);
    expect(numbers.get(a.id)).toBe(2);
    expect(numbers.get(c.id)).toBe(1);
  });

  it('cùng giây thì theo id, ổn định', () => {
    const a = make({ createdAt: '2026-10-29T10:00:00.000Z' });
    const b = make({ createdAt: '2026-10-29T10:00:00.000Z' });
    expect(numberPins([b, a]).get(a.id)).toBe(1);
    expect(numberPins([b, a]).get(b.id)).toBe(2);
  });
});

describe('lọc thread', () => {
  const human = make({ createdAt: '2026-10-29T01:00:00.000Z' });
  const fixed = make({ status: 'fixed', createdAt: '2026-10-29T02:00:00.000Z' });
  const wontfix = make({ status: 'wontfix', createdAt: '2026-10-29T03:00:00.000Z' });
  const closed = make({ status: 'closed', createdAt: '2026-10-29T04:00:00.000Z', frame: 'S08' });
  const agent = make({ by: { kind: 'agent', name: 'designer-theory' }, createdAt: '2026-10-29T05:00:00.000Z', frame: 'S08' });
  const all = [human, fixed, wontfix, closed, agent];

  it('Mở chỉ có thread open, mới nhất trước', () => {
    expect(filterThreads(all, DEFAULT_FILTER).map((comment) => comment.id)).toEqual([agent.id, human.id]);
  });

  it('Đã sửa chỉ có thread fixed; Tất cả có mọi trạng thái', () => {
    expect(filterThreads(all, { ...DEFAULT_FILTER, status: 'fixed' })).toEqual([fixed]);
    expect(filterThreads(all, { ...DEFAULT_FILTER, status: 'all' })).toHaveLength(5);
  });

  it('lọc theo frame và theo người viết', () => {
    expect(filterThreads(all, { status: 'all', frame: 'S08', author: '' }).map((comment) => comment.id)).toEqual([agent.id, closed.id]);
    expect(filterThreads(all, { status: 'all', frame: '', author: 'agent' })).toEqual([agent]);
    expect(filterThreads(all, { status: 'all', frame: '', author: authorKey({ kind: 'human', name: 'Hải' }) })).toHaveLength(4);
  });

  it('số trên chip tính trong phạm vi frame và người viết, không theo chip đang chọn', () => {
    expect(countThreads(all, { frame: '', author: '' })).toEqual({ open: 2, fixed: 1, all: 5 });
    expect(countThreads(all, { frame: 'S08', author: '' })).toEqual({ open: 1, fixed: 0, all: 2 });
    expect(countThreads(all, { frame: 'S03', author: '' })).toEqual({ open: 0, fixed: 0, all: 0 });
  });

  it('người viết: người theo tên A đến Z, mọi agent gom một lựa chọn', () => {
    const other = make({ by: { kind: 'human', name: 'An' } });
    const second = make({ by: { kind: 'agent', name: 'khác' } });
    expect(authorOptions([human, other, agent, second])).toEqual([
      { value: 'human:An', name: 'An' },
      { value: 'human:Hải', name: 'Hải' },
      { value: 'agent', name: null },
    ]);
    expect(authorOptions([human])).toEqual([{ value: 'human:Hải', name: 'Hải' }]);
  });
});

describe('pinVisible', () => {
  it('Đã đóng chỉ hiện ở bộ lọc Tất cả, hoặc khi đang mở popover', () => {
    const closed = make({ status: 'closed' });
    expect(pinVisible(closed, 'open', null)).toBe(false);
    expect(pinVisible(closed, 'fixed', null)).toBe(false);
    expect(pinVisible(closed, 'all', null)).toBe(true);
    expect(pinVisible(closed, 'open', closed.id)).toBe(true);
  });

  it('Mở, Đã sửa và Không sửa luôn hiện', () => {
    for (const status of ['open', 'fixed', 'wontfix'] as const) expect(pinVisible(make({ status }), 'open', null)).toBe(true);
  });
});

describe('lý do Không sửa', () => {
  const agent = { kind: 'agent', name: 'designer-theory' } as const;
  const at = '2026-10-29T11:40:00.000Z';
  const first = { id: 'm1', author: { kind: 'human', name: 'Hải' }, body: 'to hơn', at: '2026-10-29T11:10:00.000Z' } as const;
  const reason = { id: 'm2', author: agent, body: 'giữ nguyên', at } as const;

  it('tin cuối do người đặt trạng thái viết lúc đặt là lý do, và không lặp trong danh sách tin', () => {
    const comment = make({ status: 'wontfix', messages: [first, reason], resolution: { status: 'wontfix', by: agent, at, frameVersion: 'aaaaaaa' } });
    expect(reasonOf(comment)).toBe(comment.messages[1]);
    expect(visibleMessages(comment)).toEqual([first]);
  });

  it('không có lý do khi không phải wontfix, hoặc tin cuối không đi cùng lúc đặt', () => {
    const open = make({ status: 'open', messages: [first, reason] });
    expect(reasonOf(open)).toBeUndefined();
    const later = make({ status: 'wontfix', messages: [first, { ...reason, at: '2026-10-29T12:00:00.000Z' }], resolution: { status: 'wontfix', by: agent, at, frameVersion: 'aaaaaaa' } });
    expect(reasonOf(later)).toBeUndefined();
    expect(visibleMessages(later)).toHaveLength(2);
  });
});
