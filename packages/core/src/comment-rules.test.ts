import { afterEach, describe, expect, it } from 'vitest';
import { CommentSchema, type Comment, type FrameNodes } from '@studio/contract';
import { applyStatusChange, computePins, humanActor, type Actor } from './comment-rules.js';
import { StudioError } from './errors.js';

const human: Actor = { kind: 'human', name: 'Hải' };
const agent: Actor = { kind: 'agent', name: 'designer-theory' };
const NOW = new Date('2026-10-30T03:00:00.000Z');

const comment = (patch: Partial<Comment> = {}): Comment => ({
  schemaVersion: 1,
  id: '01JB4A7Q3V8N2M5K6R9T0XYZ4B',
  project: 'starnest/hoc-lai-o-to',
  frame: 'S07',
  frameVersion: '891854d06669',
  anchor: { node: 'S07.next', offset: { x: 0.5, y: 0.5 }, framePoint: { x: 100, y: 200 }, textQuote: 'Câu tiếp' },
  status: 'open',
  createdBy: human,
  createdAt: '2026-10-29T10:12:00+07:00',
  messages: [{ id: '01JB4A7Q3V8N2M5K6R9T0XYZ4C', author: human, body: 'Nút này nên rõ hơn', at: '2026-10-29T10:12:00+07:00' }],
  ...patch,
});

const change = (status: Comment['status'], actor: Actor, reason?: string, base = comment()) =>
  applyStatusChange(base, { status, ...(reason !== undefined && { reason }), actor, frameVersion: 'aaaaaaaaaaaa', now: NOW });

const codeOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as StudioError).code;
  }
  return undefined;
};

describe('AC27: luật trạng thái', () => {
  it('closed chỉ human đặt được; agent đặt thì COMMENT_FORBIDDEN và không đổi gì', () => {
    const base = comment();
    expect(codeOf(() => change('closed', agent, undefined, base))).toBe('COMMENT_FORBIDDEN');
    expect(base.status).toBe('open');
    expect(change('closed', human).status).toBe('closed');
  });

  it('wontfix cần reason không rỗng, thiếu hoặc chỉ khoảng trắng là REASON_REQUIRED', () => {
    expect(codeOf(() => change('wontfix', agent))).toBe('REASON_REQUIRED');
    expect(codeOf(() => change('wontfix', human, ''))).toBe('REASON_REQUIRED');
    expect(codeOf(() => change('wontfix', human, '   '))).toBe('REASON_REQUIRED');
  });

  it('wontfix thêm reason thành một message của người đặt', () => {
    const next = change('wontfix', agent, ' Theo brief, giữ nguyên ');
    expect(next.messages).toHaveLength(2);
    expect(next.messages[1]).toMatchObject({ author: agent, body: 'Theo brief, giữ nguyên', at: NOW.toISOString() });
    expect(next.messages[1]?.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it.each(['fixed', 'wontfix', 'closed'] as const)('%s ghi resolution { status, by, at, frameVersion hiện tại }', (status) => {
    const next = change(status, human, 'lý do');
    expect(next.resolution).toEqual({ status, by: human, at: NOW.toISOString(), frameVersion: 'aaaaaaaaaaaa' });
    expect(next.status).toBe(status);
    expect(CommentSchema.safeParse(next).success).toBe(true);
  });

  it('fixed và closed không thêm message', () => {
    expect(change('fixed', agent).messages).toHaveLength(1);
    expect(change('closed', human).messages).toHaveLength(1);
  });

  it('open xoá resolution', () => {
    const closed = change('closed', human);
    const reopened = change('open', human, undefined, closed);
    expect(reopened.status).toBe('open');
    expect(reopened).not.toHaveProperty('resolution');
    expect(CommentSchema.safeParse(reopened).success).toBe(true);
  });

  it('không sửa comment đầu vào', () => {
    const base = comment({ status: 'fixed', resolution: { status: 'fixed', by: agent, at: NOW.toISOString(), frameVersion: 'bbbbbbbbbbbb' } });
    const snapshot = structuredClone(base);
    change('open', human, undefined, base);
    expect(base).toEqual(snapshot);
  });
});

describe('AC28: người viết human', () => {
  const previous = process.env.STUDIO_USER_NAME;
  afterEach(() => {
    if (previous === undefined) delete process.env.STUDIO_USER_NAME;
    else process.env.STUDIO_USER_NAME = previous;
  });

  it('lấy từ STUDIO_USER_NAME', () => {
    process.env.STUDIO_USER_NAME = 'Hải Nguyễn';
    expect(humanActor()).toEqual({ kind: 'human', name: 'Hải Nguyễn' });
  });

  it('không có hoặc rỗng thì dùng tên tài khoản hệ điều hành', () => {
    delete process.env.STUDIO_USER_NAME;
    const fallback = humanActor();
    expect(fallback.kind).toBe('human');
    expect(fallback.name.length).toBeGreaterThan(0);
    process.env.STUDIO_USER_NAME = '  ';
    expect(humanActor()).toEqual(fallback);
  });
});

describe('AC20: pins', () => {
  const nodes = (map: FrameNodes['nodes']): FrameNodes => ({ schemaVersion: 1, frame: 'S07', version: '891854d06669', theme: 'light', nodes: map });

  it('node còn: via node, điểm theo offset trong hộp mới', () => {
    const map = nodes({ 'S07.next': { rect: { x: 10, y: 20, width: 200, height: 40 }, text: 'Câu tiếp' } });
    const pin = computePins([comment()], () => map)['01JB4A7Q3V8N2M5K6R9T0XYZ4B'];
    expect(pin).toEqual({ point: { x: 110, y: 40 }, via: 'node', changed: false, pending: false });
  });

  it('node mất nhưng chữ còn: via text', () => {
    const map = nodes({ 'S07.other': { rect: { x: 0, y: 100, width: 100, height: 10 }, text: '  Câu\n tiếp  ' } });
    const pin = computePins([comment()], () => map)['01JB4A7Q3V8N2M5K6R9T0XYZ4B'];
    expect(pin).toEqual({ point: { x: 50, y: 105 }, via: 'text', changed: false, pending: false });
  });

  it('không tìm thấy gì: via point, changed true, pending false', () => {
    const pin = computePins([comment()], () => nodes({}))['01JB4A7Q3V8N2M5K6R9T0XYZ4B'];
    expect(pin).toEqual({ point: { x: 100, y: 200 }, via: 'point', changed: true, pending: false });
  });

  it('chưa có bản đồ: via point, changed false, pending true', () => {
    const pin = computePins([comment()], () => undefined)['01JB4A7Q3V8N2M5K6R9T0XYZ4B'];
    expect(pin).toEqual({ point: { x: 100, y: 200 }, via: 'point', changed: false, pending: true });
  });
});
