import type { Comment, CommentPin, CommentsResponse } from '@studio/contract';
import { resolveAnchor, type AnchorPoint, type ResolvedAnchor } from '@studio/contract/anchor';
import { appMessage, type AppMessage, type RuntimeMessage } from '@studio/contract/runtime-messages';
import { numberPins } from './threads.js';

/** Vị trí ghim trong frame (toạ độ frame). */
export interface PinPosition {
  point: AnchorPoint;
  /** Không còn tìm được phần tử neo: ghim đứng ở `framePoint`, UI ghi "Phần tử đã đổi". */
  changed: boolean;
  /** Phiên bản hiện tại chưa có bản đồ node: vị trí tạm. */
  pending: boolean;
}

export interface CommentsState {
  loaded: boolean;
  comments: readonly Comment[];
  pins: Readonly<Record<string, PinPosition>>;
  /** Số thứ tự trong frame theo `createdAt`. */
  numbers: ReadonlyMap<string, number>;
}

const pendingPin = (comment: Comment): CommentPin => ({ point: { ...comment.anchor.framePoint }, via: 'point', changed: false, pending: true });

const samePin = (a: ResolvedAnchor | undefined, b: ResolvedAnchor) => !!a && a.point.x === b.point.x && a.point.y === b.point.y && a.changed === b.changed;

/**
 * Góp ý và vị trí ghim, nằm ngoài React (cập nhật qua WS, kết quả giải neo của iframe). Vị trí lấy theo thứ tự ưu tiên:
 * kết quả `resolve-anchors` của iframe đang sống (DOM thật), rồi vị trí server tính trên bản đồ node (ảnh chụp).
 * Gỡ iframe thì bỏ kết quả của frame đó: ghim về vị trí của server.
 */
export class CommentStore {
  #state: CommentsState = { loaded: false, comments: [], pins: {}, numbers: new Map() };
  #server: Record<string, CommentPin> = {};
  readonly #live = new Map<string, ResolvedAnchor>();
  readonly #posts = new Map<string, (message: AppMessage) => void>();
  /** Frame có runtime đã `ready`: chỉ frame đó mới được hỏi. */
  readonly #ready = new Set<string>();
  /** Câu hỏi giải neo gửi lần cuối của từng frame, để không hỏi lại khi danh sách neo không đổi. */
  readonly #asked = new Map<string, string>();
  readonly #listeners = new Set<() => void>();

  get state(): CommentsState {
    return this.#state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Số góp ý mở của frame. */
  openCount(frame: string): number {
    return this.#state.comments.filter((comment) => comment.frame === frame && comment.status === 'open').length;
  }

  /** Kết quả `GET comments`. Vị trí tạm (`pending`) không đè vị trí đã tính: ghim không nhảy trong lúc chờ bản đồ node mới. */
  setData({ comments, pins }: CommentsResponse): void {
    const previous = this.#server;
    this.#server = {};
    for (const comment of comments) {
      const pin = pins[comment.id];
      const old = previous[comment.id];
      this.#server[comment.id] = pin && !(pin.pending && old && !old.pending) ? pin : (old ?? pin ?? pendingPin(comment));
    }
    for (const id of [...this.#live.keys()]) if (!this.#server[id]) this.#live.delete(id);
    this.#commit(comments, true);
  }

  /** Một góp ý vừa tạo hoặc vừa đổi (phản hồi của POST, PATCH). */
  upsert(comment: Comment): void {
    const list = this.#state.comments;
    const found = list.some((candidate) => candidate.id === comment.id);
    this.#server[comment.id] ??= pendingPin(comment);
    this.#commit(found ? list.map((candidate) => (candidate.id === comment.id ? comment : candidate)) : [...list, comment], true);
  }

  /** Đăng ký đường gửi tin xuống iframe của `frame`; gỡ thì bỏ kết quả giải neo của frame đó. */
  attach(frame: string, post: (message: AppMessage) => void): () => void {
    this.#posts.set(frame, post);
    return () => {
      if (this.#posts.get(frame) !== post) return;
      this.#posts.delete(frame);
      this.suspend(frame);
      let dropped = false;
      for (const comment of this.#state.comments) if (comment.frame === frame) dropped = this.#live.delete(comment.id) || dropped;
      if (dropped) this.#commit(this.#state.comments, false);
    };
  }

  /** Iframe đang nạp lại: chưa hỏi được cho tới khi `refresh`. */
  suspend(frame: string): void {
    this.#ready.delete(frame);
    this.#asked.delete(frame);
  }

  /** Runtime của `frame` đã `ready`: hỏi lại vị trí mọi neo của frame. */
  refresh(frame: string): void {
    this.#ready.add(frame);
    this.#ask(frame, true);
  }

  /** Tin `anchors-resolved` của runtime: ghép hộp tìm được vào `resolveAnchor`. Tin khác bỏ qua. */
  receive(frame: string, message: RuntimeMessage): void {
    if (message.type !== 'anchors-resolved' || !this.#posts.has(frame)) return;
    const byId = new Map(this.#state.comments.map((comment) => [comment.id, comment]));
    let changed = false;
    for (const result of message.results) {
      const comment = byId.get(result.id);
      if (comment?.frame !== frame) continue;
      const resolved = resolveAnchor(comment.anchor, { byNode: () => result.byNode, byText: () => result.byText });
      if (!samePin(this.#live.get(comment.id), resolved)) {
        this.#live.set(comment.id, resolved);
        changed = true;
      }
    }
    if (changed) this.#commit(this.#state.comments, false);
  }

  #ask(frame: string, force: boolean): void {
    const post = this.#posts.get(frame);
    if (!post || !this.#ready.has(frame)) return;
    const anchors = this.#state.comments.filter((comment) => comment.frame === frame).map(({ id, anchor }) => ({ id, node: anchor.node, ...(anchor.textQuote && { textQuote: anchor.textQuote }) }));
    const key = JSON.stringify(anchors);
    if (anchors.length === 0 || (!force && this.#asked.get(frame) === key)) return;
    this.#asked.set(frame, key);
    post(appMessage('resolve-anchors', { anchors }));
  }

  #commit(comments: readonly Comment[], ask: boolean): void {
    const pins: Record<string, PinPosition> = {};
    for (const comment of comments) {
      const live = this.#live.get(comment.id);
      const server = this.#server[comment.id];
      if (live) pins[comment.id] = { point: live.point, changed: live.changed, pending: false };
      else if (server) pins[comment.id] = { point: server.point, changed: server.changed, pending: server.pending };
    }
    this.#state = { loaded: true, comments, pins, numbers: numberPins(comments) };
    if (ask) for (const frame of new Set(comments.map((comment) => comment.frame))) this.#ask(frame, false);
    for (const listener of this.#listeners) listener();
  }
}
