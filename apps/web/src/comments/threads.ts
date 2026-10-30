import type { Comment } from '@studio/contract';

type Actor = Comment['createdBy'];
type Message = Comment['messages'][number];

export type StatusFilter = 'open' | 'fixed' | 'all';

export interface ThreadFilter {
  status: StatusFilter;
  /** Id frame, rỗng là mọi frame. */
  frame: string;
  /** `authorKey` của người viết, rỗng là mọi người. */
  author: string;
}

export const DEFAULT_FILTER: ThreadFilter = { status: 'open', frame: '', author: '' };

const byCreated = (a: Comment, b: Comment) => (a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt));

/** Số thứ tự của ghim trong frame của nó, theo `createdAt` (mọi trạng thái đều được đánh số, nên số không đổi khi lọc). */
export function numberPins(comments: readonly Comment[]): Map<string, number> {
  const next = new Map<string, number>();
  const numbers = new Map<string, number>();
  for (const comment of [...comments].sort(byCreated)) {
    const number = (next.get(comment.frame) ?? 0) + 1;
    next.set(comment.frame, number);
    numbers.set(comment.id, number);
  }
  return numbers;
}

/** Mọi agent chung một lựa chọn "Agent"; người thì theo tên. */
export const authorKey = (actor: Actor): string => (actor.kind === 'agent' ? 'agent' : `human:${actor.name}`);

export interface AuthorOption {
  value: string;
  /** Tên người viết, hoặc `null` cho lựa chọn gom mọi agent (UI ghi bằng chuỗi "Agent"). */
  name: string | null;
}

/** Người viết thread có trong danh sách: người theo tên (A đến Z), rồi "Agent" nếu có thread của agent. */
export function authorOptions(comments: readonly Comment[]): AuthorOption[] {
  const humans = new Set<string>();
  let agent = false;
  for (const { createdBy } of comments) {
    if (createdBy.kind === 'agent') agent = true;
    else humans.add(createdBy.name);
  }
  const options = [...humans].sort((a, b) => a.localeCompare(b)).map((name): AuthorOption => ({ value: `human:${name}`, name }));
  return agent ? [...options, { value: 'agent', name: null }] : options;
}

const matchesScope = (comment: Comment, { frame, author }: Pick<ThreadFilter, 'frame' | 'author'>) =>
  (frame === '' || comment.frame === frame) && (author === '' || authorKey(comment.createdBy) === author);

const matchesStatus = (comment: Comment, status: StatusFilter) => status === 'all' || comment.status === status;

/** Thread hiện trong panel: khớp bộ lọc, mới nhất trước. */
export function filterThreads(comments: readonly Comment[], filter: ThreadFilter): Comment[] {
  return comments.filter((comment) => matchesScope(comment, filter) && matchesStatus(comment, filter.status)).sort((a, b) => byCreated(b, a));
}

/** Số thread của từng chip trạng thái, tính trong phạm vi frame và người viết đang lọc. */
export function countThreads(comments: readonly Comment[], filter: Pick<ThreadFilter, 'frame' | 'author'>): Record<StatusFilter, number> {
  const scoped = comments.filter((comment) => matchesScope(comment, filter));
  return { open: scoped.filter((comment) => comment.status === 'open').length, fixed: scoped.filter((comment) => comment.status === 'fixed').length, all: scoped.length };
}

/** Ghim Đã đóng chỉ hiện ở bộ lọc Tất cả; thread đang mở popover luôn có ghim. */
export const pinVisible = (comment: Comment, status: StatusFilter, openId: string | null): boolean =>
  comment.status !== 'closed' || status === 'all' || comment.id === openId;

/** Lý do `Không sửa`: tin cuối do người đặt trạng thái viết ngay lúc đặt (core ghi lý do thành một tin). */
export function reasonOf(comment: Comment): Message | undefined {
  const { resolution } = comment;
  const last = comment.messages.at(-1);
  if (comment.status !== 'wontfix' || !resolution || !last || comment.messages.length < 2) return undefined;
  return last.at === resolution.at && last.author.name === resolution.by.name && last.author.kind === resolution.by.kind ? last : undefined;
}

/** Tin của thread trừ lý do `Không sửa` (lý do hiện thành khối riêng). */
export const visibleMessages = (comment: Comment): Message[] => {
  const reason = reasonOf(comment);
  return reason ? comment.messages.filter((message) => message !== reason) : comment.messages;
};
