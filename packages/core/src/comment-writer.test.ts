import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommentSchema } from '@studio/contract';
import { addCommentFileMessage, createCommentFile, readCommentFile, replyCommentFile, setCommentFileStatus, writeCommentFile } from './comment-writer.js';
import { commentRel, type Actor } from './comment-rules.js';
import { StudioError } from './errors.js';

const human: Actor = { kind: 'human', name: 'Hải' };
const agent: Actor = { kind: 'agent', name: 'designer-theory' };
const anchor = { node: 'S07.next', offset: { x: 0.5, y: 0.5 }, framePoint: { x: 100, y: 200 } };

describe('ghi comment tách khỏi StudioCore', () => {
  let dir: string;
  const create = () => createCommentFile(dir, { project: 'starnest/hoc-lai-o-to', frame: 'S07', frameVersion: 'aaaaaaaaaaaa', anchor, body: 'Nút này nên rõ hơn', actor: human });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'studio-comment-writer-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('tạo thread hợp lệ: id ULID, open, tin đầu của người tạo', async () => {
    const comment = await create();
    expect(comment).toMatchObject({ frame: 'S07', frameVersion: 'aaaaaaaaaaaa', status: 'open', createdBy: human });
    expect(comment.messages.map((message) => message.body)).toEqual(['Nút này nên rõ hơn']);
    expect(CommentSchema.parse(JSON.parse(await readFile(join(dir, commentRel(comment.id)), 'utf8')))).toEqual(comment);
  });

  it('nhiều reply cùng lúc vào một comment: hàng đợi giữ đủ, không mất tin nào, không để file tạm', async () => {
    const { id } = await create();
    await Promise.all(Array.from({ length: 12 }, (_, index) => addCommentFileMessage(dir, id, `Trả lời ${index}`, agent)));
    const saved = await readCommentFile(dir, id);
    expect(saved?.messages).toHaveLength(13);
    expect(new Set(saved?.messages.map((message) => message.body)).size).toBe(13);
    expect((await readdir(join(dir, 'comments'))).filter((name) => name.endsWith('.studio-tmp'))).toEqual([]);
  });

  it('reply và đổi trạng thái đồng thời đều được giữ lại', async () => {
    const { id } = await create();
    await Promise.all([addCommentFileMessage(dir, id, 'Đã sửa', agent), setCommentFileStatus(dir, id, { status: 'fixed' }, () => 'bbbbbbbbbbbb', agent)]);
    const saved = await readCommentFile(dir, id);
    expect(saved?.status).toBe('fixed');
    expect(saved?.resolution?.frameVersion).toBe('bbbbbbbbbbbb');
    expect(saved?.messages).toHaveLength(2);
  });

  it('luật AC27 giữ nguyên: agent không đặt closed, wontfix cần reason', async () => {
    const { id } = await create();
    await expect(setCommentFileStatus(dir, id, { status: 'closed' }, () => 'bbbbbbbbbbbb', agent)).rejects.toMatchObject({ code: 'COMMENT_FORBIDDEN' });
    await expect(setCommentFileStatus(dir, id, { status: 'wontfix' }, () => 'bbbbbbbbbbbb', human)).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    expect((await readCommentFile(dir, id))?.status).toBe('open');
  });

  it('comment không có: COMMENT_NOT_FOUND; một lần ghi lỗi không chặn lần sau', async () => {
    await expect(addCommentFileMessage(dir, '01JB4A7Q3V8N2M5K6R9T0XYZ4B', 'x', human)).rejects.toBeInstanceOf(StudioError);
    const comment = await create();
    await expect(writeCommentFile(dir, comment.id, () => {
      throw new Error('hỏng');
    })).rejects.toThrow('hỏng');
    await expect(addCommentFileMessage(dir, comment.id, 'vẫn ghi được', human)).resolves.toBeDefined();
  });

  it('replyCommentFile: message và trạng thái trong một lần ghi; wontfix thiếu lý do thì không ghi gì', async () => {
    const { id } = await create();
    const version = () => 'bbbbbbbbbbbb';
    await expect(replyCommentFile(dir, id, 'Để nguyên', { status: 'wontfix', reason: '   ' }, version, agent)).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    expect((await readCommentFile(dir, id))?.messages).toHaveLength(1);

    const fixed = await replyCommentFile(dir, id, 'Đã sửa', { status: 'fixed' }, version, agent);
    expect(fixed.status).toBe('fixed');
    expect(fixed.messages.map((message) => message.body)).toEqual(['Nút này nên rõ hơn', 'Đã sửa']);
    expect(fixed.resolution).toMatchObject({ status: 'fixed', by: agent, frameVersion: 'bbbbbbbbbbbb' });
    await expect(replyCommentFile(dir, '01ARZ3NDEKTSV4RRFFQ69G5FAV', 'x', undefined, version, agent)).rejects.toMatchObject({ code: 'COMMENT_NOT_FOUND' });
  });
});
