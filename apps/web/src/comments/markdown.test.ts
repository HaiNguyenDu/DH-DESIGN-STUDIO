import { describe, expect, it } from 'vitest';
import type { Comment } from '@studio/contract';
import { commentsMarkdown, type MarkdownFrame } from './markdown.js';

const frames: MarkdownFrame[] = [
  { id: 'S01', code: 'S01', title: 'Chào mừng' },
  { id: 'S07', code: 'S07', title: 'Làm bài thi' },
  { id: 'S07@offline', code: 'S07', title: 'Mất mạng khi nộp' },
];

const human = { kind: 'human', name: 'Hải' } as const;
const agent = { kind: 'agent', name: 'designer-theory' } as const;

const make = (id: string, patch: Partial<Comment> = {}): Comment => ({
  schemaVersion: 1,
  id,
  project: 'ws/p',
  frame: 'S07',
  frameVersion: 'aaaaaaa',
  anchor: { node: 'S07.next', offset: { x: 0.5, y: 0.5 }, framePoint: { x: 1, y: 1 } },
  status: 'open',
  createdBy: human,
  createdAt: '2026-10-29T10:00:00.000Z',
  messages: [{ id: `${id}m`, author: human, body: 'Nút này nên ghi rõ "Câu 13"', at: '2026-10-29T10:00:00.000Z' }],
  ...patch,
});

const never = () => false;

describe('commentsMarkdown (AC32)', () => {
  it('không có góp ý mở thì rỗng và đếm 0', () => {
    expect(commentsMarkdown([], frames, never)).toEqual({ text: '', count: 0 });
    expect(commentsMarkdown([make('A', { status: 'fixed' }), make('B', { status: 'closed' }), make('C', { status: 'wontfix' })], frames, never)).toEqual({ text: '', count: 0 });
  });

  it('một góp ý: tiêu đề màn, id, data-node trong backtick, nội dung tin đầu', () => {
    const { text, count } = commentsMarkdown([make('01JA')], frames, never);
    expect(count).toBe(1);
    expect(text).toBe('## S07 · Làm bài thi\n\n- id: 01JA\n  data-node: `S07.next`\n  Nội dung: Nút này nên ghi rõ "Câu 13"\n');
  });

  it('chỉ lấy góp ý open, không phụ thuộc trạng thái khác', () => {
    const { text, count } = commentsMarkdown([make('OPEN'), make('FIXED', { status: 'fixed' }), make('CLOSED', { status: 'closed' })], frames, never);
    expect(count).toBe(1);
    expect(text).toContain('OPEN');
    expect(text).not.toContain('FIXED');
    expect(text).not.toContain('CLOSED');
  });

  it('textQuote chỉ có khi anchor có chữ', () => {
    const quoted = make('Q', { anchor: { node: 'S07.next', offset: { x: 0, y: 0 }, framePoint: { x: 0, y: 0 }, textQuote: 'Câu tiếp' } });
    expect(commentsMarkdown([quoted], frames, never).text).toContain('Chữ: "Câu tiếp"');
    expect(commentsMarkdown([make('N')], frames, never).text).not.toContain('Chữ:');
  });

  it('phần tử đã đổi: ghi nhãn thay cho data-node', () => {
    const { text } = commentsMarkdown([make('X')], frames, (id) => id === 'X');
    expect(text).toContain('data-node: Phần tử đã đổi');
    expect(text).not.toContain('`S07.next`');
  });

  it('trả lời thụt lề kèm tên người viết', () => {
    const comment = make('R', {
      messages: [
        { id: 'm1', author: human, body: 'Làm nhạt nút Câu trước', at: '2026-10-29T10:00:00.000Z' },
        { id: 'm2', author: agent, body: 'Giữ viền hay ghost?', at: '2026-10-29T11:00:00.000Z' },
        { id: 'm3', author: human, body: 'Chuyển sang ghost', at: '2026-10-29T12:00:00.000Z' },
      ],
    });
    expect(commentsMarkdown([comment], frames, never).text).toContain('  Trả lời:\n    - designer-theory: Giữ viền hay ghost?\n    - Hải: Chuyển sang ghost\n');
  });

  it('nhiều dòng thì dòng sau thụt vào dưới mục', () => {
    const comment = make('M', { messages: [{ id: 'm1', author: human, body: 'dòng một\ndòng hai', at: '2026-10-29T10:00:00.000Z' }] });
    expect(commentsMarkdown([comment], frames, never).text).toContain('  Nội dung: dòng một\n    dòng hai\n');
  });

  it('nhóm theo màn theo thứ tự frame, trong nhóm theo thời gian tạo; frame lạ ở cuối', () => {
    const { text, count } = commentsMarkdown(
      [
        make('LATE', { createdAt: '2026-10-29T12:00:00.000Z' }),
        make('GHOST', { frame: 'S99' }),
        make('STATE', { frame: 'S07@offline' }),
        make('FIRST', { frame: 'S01' }),
        make('EARLY', { createdAt: '2026-10-29T09:00:00.000Z' }),
      ],
      frames,
      never,
    );
    expect(count).toBe(5);
    const headings = text.split('\n').filter((line) => line.startsWith('## '));
    expect(headings).toEqual(['## S01 · Chào mừng', '## S07 · Làm bài thi', '## S07 · Mất mạng khi nộp', '## S99']);
    expect(text.indexOf('EARLY')).toBeLessThan(text.indexOf('LATE'));
  });
});
