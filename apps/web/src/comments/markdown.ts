import type { Comment } from '@studio/contract';
import { vi } from '../i18n/vi.js';

export interface MarkdownFrame {
  id: string;
  /** Mã màn (`S07`). */
  code: string;
  /** Tên màn. */
  title: string;
}

export interface CommentsMarkdown {
  text: string;
  /** Số góp ý mở có trong `text`. */
  count: number;
}

/** Nhiều dòng thì các dòng sau thụt vào dưới dòng đầu của mục. */
const indent = (text: string, spaces: number) => text.split('\n').join(`\n${' '.repeat(spaces)}`);

function entry(comment: Comment, changed: boolean): string[] {
  const [first, ...replies] = comment.messages;
  const { anchor } = comment;
  const lines = [`- id: ${comment.id}`, `  data-node: ${changed ? vi.comments.anchorChanged : `\`${anchor.node}\``}`];
  if (anchor.textQuote) lines.push(`  ${vi.comments.mdQuote}: "${anchor.textQuote}"`);
  lines.push(`  ${vi.comments.mdBody}: ${indent(first?.body ?? '', 4)}`);
  if (replies.length > 0) {
    lines.push(`  ${vi.comments.mdReplies}:`);
    for (const reply of replies) lines.push(`    - ${reply.author.name}: ${indent(reply.body, 6)}`);
  }
  return lines;
}

/**
 * Markdown "Chép cho agent" (AC32): mọi góp ý `open` của project, nhóm theo màn (thứ tự frame của canvas, frame lạ ở cuối),
 * trong nhóm theo thứ tự tạo. `changed(id)` cho biết phần tử neo đã đổi: ghi nhãn "Phần tử đã đổi" thay cho data-node.
 */
export function commentsMarkdown(comments: readonly Comment[], frames: readonly MarkdownFrame[], changed: (id: string) => boolean): CommentsMarkdown {
  const open = comments.filter((comment) => comment.status === 'open');
  const order = new Map(frames.map((frame, index) => [frame.id, index]));
  const heading = (id: string) => {
    const frame = frames.find((candidate) => candidate.id === id);
    return frame ? `## ${frame.code} · ${frame.title}` : `## ${id}`;
  };
  const groups = new Map<string, Comment[]>();
  for (const comment of [...open].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
    groups.set(comment.frame, [...(groups.get(comment.frame) ?? []), comment]);
  }
  const ids = [...groups.keys()].sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || a.localeCompare(b));
  const blocks = ids.map((id) => [heading(id), '', ...(groups.get(id) ?? []).flatMap((comment) => entry(comment, changed(comment.id)))].join('\n'));
  return { text: blocks.length > 0 ? `${blocks.join('\n\n')}\n` : '', count: open.length };
}
