import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CommentSchema, type Comment, type CreateCommentBody, type PatchCommentBody } from '@studio/contract';
import { writeJsonAtomic } from './atomic-write.js';
import { applyStatusChange, commentRel, humanActor, newMessage, type Actor } from './comment-rules.js';
import { StudioError } from './errors.js';
import { newUlid } from './ulid.js';
import { fileQueue } from './write-queue.js';

/** Ghi comment không cần StudioCore (CLI khi server tắt dùng đúng các hàm này). Mọi lần ghi xếp hàng theo từng comment trong tiến trình. */

const existing = (comment: Comment | undefined, id: string): Comment => {
  if (!comment) throw new StudioError('COMMENT_NOT_FOUND', `Không có comment "${id}" trong project`);
  return comment;
};

/** Bản hợp lệ của comment trên đĩa; chưa có file, đang ghi dở hay sai schema thì `undefined`. */
export async function readCommentFile(projectDir: string, id: string): Promise<Comment | undefined> {
  try {
    const parsed = CommentSchema.safeParse(JSON.parse(await readFile(join(projectDir, commentRel(id)), 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Đọc bản hiện tại từ đĩa (để không đè lên lần sửa tay), đổi, rồi ghi nguyên tử.
 * `fallback` là bản dự phòng khi file trên đĩa không đọc được (index của core).
 */
export function writeCommentFile(projectDir: string, id: string, change: (current: Comment | undefined) => Comment, fallback?: () => Comment | undefined): Promise<Comment> {
  const rel = commentRel(id);
  return fileQueue.run(join(projectDir, rel), async () => {
    const next = CommentSchema.parse(change((await readCommentFile(projectDir, id)) ?? fallback?.()));
    await mkdir(join(projectDir, 'comments'), { recursive: true });
    await writeJsonAtomic(join(projectDir, rel), next);
    return next;
  });
}

export interface NewCommentInput extends CreateCommentBody {
  /** `<workspace>/<project>`. */
  project: string;
  /** Phiên bản hiện tại của frame. */
  frameVersion: string;
  actor?: Actor;
  now?: Date;
}

/** Tạo thread: id ULID, `status: open`, tin đầu của `actor` (mặc định human). */
export function createCommentFile(projectDir: string, input: NewCommentInput): Promise<Comment> {
  const actor = input.actor ?? humanActor();
  const now = input.now ?? new Date();
  const id = newUlid(now.getTime());
  const comment = CommentSchema.parse({
    schemaVersion: 1,
    id,
    project: input.project,
    frame: input.frame,
    frameVersion: input.frameVersion,
    anchor: input.anchor,
    status: 'open',
    createdBy: actor,
    createdAt: now.toISOString(),
    messages: [newMessage(actor, input.body, now)],
  });
  return writeCommentFile(projectDir, id, () => comment);
}

export function addCommentFileMessage(projectDir: string, id: string, body: string, actor: Actor = humanActor(), fallback?: () => Comment | undefined): Promise<Comment> {
  return writeCommentFile(
    projectDir,
    id,
    (current) => {
      const comment = existing(current, id);
      return { ...comment, messages: [...comment.messages, newMessage(actor, body)] };
    },
    fallback,
  );
}

/** Đổi trạng thái thread theo luật AC27. `frameVersion` là phiên bản hiện tại của frame trong comment, ghi vào `resolution`. */
export function setCommentFileStatus(
  projectDir: string,
  id: string,
  change: PatchCommentBody,
  frameVersion: (comment: Comment) => string,
  actor: Actor = humanActor(),
  fallback?: () => Comment | undefined,
): Promise<Comment> {
  return writeCommentFile(
    projectDir,
    id,
    (current) => {
      const comment = existing(current, id);
      return applyStatusChange(comment, { ...change, actor, frameVersion: frameVersion(comment) });
    },
    fallback,
  );
}

/**
 * Trả lời thread, và đổi trạng thái theo `change` nếu có, trong một lần ghi: luật trạng thái từ chối (ví dụ `wontfix` thiếu lý do)
 * thì chưa có message nào được ghi.
 */
export function replyCommentFile(
  projectDir: string,
  id: string,
  body: string,
  change: PatchCommentBody | undefined,
  frameVersion: (comment: Comment) => string,
  actor: Actor = humanActor(),
  fallback?: () => Comment | undefined,
): Promise<Comment> {
  return writeCommentFile(
    projectDir,
    id,
    (current) => {
      const comment = existing(current, id);
      const replied = { ...comment, messages: [...comment.messages, newMessage(actor, body)] };
      return change ? applyStatusChange(replied, { ...change, actor, frameVersion: frameVersion(comment) }) : replied;
    },
    fallback,
  );
}
