import { userInfo } from 'node:os';
import { normalizeText, TEXT_QUOTE_MAX, type AnchorLookup, type Comment, type CommentPin, type FrameNodes, type PatchCommentBody, resolveAnchor } from '@studio/contract';
import { StudioError } from './errors.js';
import { newUlid } from './ulid.js';

export type Actor = Comment['createdBy'];

/** Người viết human của API (và CLI khi người dùng tự gõ): `STUDIO_USER_NAME`, không có thì tên tài khoản hệ điều hành. */
export const humanActor = (): Actor => ({ kind: 'human', name: process.env.STUDIO_USER_NAME?.trim() || userInfo().username });

export const commentRel = (id: string) => `comments/${id}.json`;
export const isCommentRel = (rel: string) => /^comments\/[^/]+\.json$/.test(rel);

export const newMessage = (author: Actor, body: string, now: Date = new Date()): Comment['messages'][number] => ({
  id: newUlid(now.getTime()),
  author,
  body,
  at: now.toISOString(),
});

export interface StatusChange extends PatchCommentBody {
  actor: Actor;
  /** Phiên bản hiện tại của frame, ghi vào `resolution`. */
  frameVersion: string;
  now?: Date;
}

/**
 * Luật trạng thái (AC27), dùng chung cho API và CLI:
 * - `closed` chỉ human đặt được;
 * - `wontfix` bắt buộc có `reason` không rỗng, và `reason` thành một message;
 * - `fixed`, `wontfix`, `closed` ghi `resolution`; `open` xoá `resolution`.
 */
export function applyStatusChange(comment: Comment, { status, reason, actor, frameVersion, now = new Date() }: StatusChange): Comment {
  if (status === 'closed' && actor.kind !== 'human') throw new StudioError('COMMENT_FORBIDDEN', 'Chỉ human được đặt trạng thái closed');
  const note = reason?.trim();
  if (status === 'wontfix' && !note) throw new StudioError('REASON_REQUIRED', 'wontfix cần reason không rỗng');

  const { resolution: previous, ...rest } = comment;
  void previous;
  const messages = status === 'wontfix' && note ? [...comment.messages, newMessage(actor, note, now)] : comment.messages;
  return {
    ...rest,
    status,
    messages,
    ...(status !== 'open' && { resolution: { status, by: actor, at: now.toISOString(), frameVersion } }),
  };
}

/** Giải neo mọi comment trên bản đồ node của phiên bản hiện tại (AC20). Chưa có bản đồ thì `via: 'point'`, `changed: false`, `pending: true`. */
export function computePins(comments: Comment[], nodesOf: (frame: string) => FrameNodes | undefined): Record<string, CommentPin> {
  const pins: Record<string, CommentPin> = {};
  for (const comment of comments) {
    const map = nodesOf(comment.frame);
    if (!map) {
      pins[comment.id] = { point: { ...comment.anchor.framePoint }, via: 'point', changed: false, pending: true };
      continue;
    }
    const lookup: AnchorLookup = {
      byNode: (node) => map.nodes[node]?.rect ?? null,
      byText: (quote) => Object.values(map.nodes).find((entry) => normalizeText(entry.text).slice(0, TEXT_QUOTE_MAX) === quote)?.rect ?? null,
    };
    pins[comment.id] = { ...resolveAnchor(comment.anchor, lookup), pending: false };
  }
  return pins;
}
