import type { AnchorRect } from '@studio/contract/anchor';
import { appMessage, type AppMessage, type RuntimeMessage } from '@studio/contract/runtime-messages';

/** Id của câu hỏi giải neo: chỉ có một vi phạm được tô tại một thời điểm. */
const QUERY_ID = 'violation';

export interface ViolationTarget {
  frame: string;
  node: string;
}

export interface ViolationBox {
  target: ViolationTarget;
  /** Hộp của phần tử trong iframe đang sống (toạ độ frame), `null` khi chưa hỏi được hoặc không thấy phần tử. */
  rect: AnchorRect | null;
}

/**
 * Hộp của phần tử vi phạm trong iframe thật: hỏi runtime (cùng đường `resolve-anchors` của Góp ý) nên khớp DOM đang hiện,
 * không phụ thuộc số đo lúc kiểm. Hỏi lại khi iframe nạp lại (`refresh`) hoặc đổi theme (`requery`).
 */
export class ViolationStore {
  #target: ViolationTarget | null = null;
  #state: ViolationBox | null = null;
  readonly #posts = new Map<string, (message: AppMessage) => void>();
  readonly #ready = new Set<string>();
  readonly #listeners = new Set<() => void>();

  get state(): ViolationBox | null {
    return this.#state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Phần tử cần tô (`null` là bỏ tô). */
  track(target: ViolationTarget | null): void {
    if (target?.frame === this.#target?.frame && target?.node === this.#target?.node) return;
    this.#target = target;
    this.#set(target && { target, rect: null });
    this.#ask();
  }

  attach(frame: string, post: (message: AppMessage) => void): () => void {
    this.#posts.set(frame, post);
    return () => {
      if (this.#posts.get(frame) !== post) return;
      this.#posts.delete(frame);
      this.suspend(frame);
    };
  }

  /** Iframe đang nạp lại: chưa hỏi được cho tới khi `refresh`; hộp cũ không còn đúng. */
  suspend(frame: string): void {
    this.#ready.delete(frame);
    if (this.#state && this.#state.target.frame === frame && this.#state.rect) this.#set({ ...this.#state, rect: null });
  }

  /** Runtime của `frame` đã `ready`. */
  refresh(frame: string): void {
    this.#ready.add(frame);
    if (this.#target?.frame === frame) this.#ask();
  }

  /** Hỏi lại sau khi runtime của `frame` nhận theme mới (bố cục có thể đổi theo theme). */
  requery(frame: string): void {
    if (this.#target?.frame === frame) this.#ask();
  }

  receive(frame: string, message: RuntimeMessage): void {
    if (message.type !== 'anchors-resolved' || this.#target?.frame !== frame) return;
    const result = message.results.find((item) => item.id === QUERY_ID);
    if (!result) return;
    const rect = result.byNode;
    const old = this.#state?.rect;
    if (old && rect && old.x === rect.x && old.y === rect.y && old.width === rect.width && old.height === rect.height) return;
    this.#set({ target: this.#target, rect });
  }

  #ask(): void {
    const target = this.#target;
    if (!target || !this.#ready.has(target.frame)) return;
    this.#posts.get(target.frame)?.(appMessage('resolve-anchors', { anchors: [{ id: QUERY_ID, node: target.node }] }));
  }

  #set(state: ViolationBox | null): void {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}
