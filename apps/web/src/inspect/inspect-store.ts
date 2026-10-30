import { appMessage, type AppMessage, type NodeBox, type NodeInfo, type RuntimeMessage } from '@studio/contract/runtime-messages';

export interface HoverState {
  frame: string;
  target: NodeBox;
}

export interface SelectionState {
  frame: string;
  info: NodeInfo;
}

export interface InspectState {
  hover: HoverState | null;
  selected: SelectionState | null;
  /** Đang giữ ⌥ để đo. */
  measuring: boolean;
}

export type Direction = 'parent' | 'child';

const sameRect = (a: NodeBox['rect'], b: NodeBox['rect']) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * Trạng thái Inspect nằm ngoài React để hover (bắn liên tục) chỉ vẽ lại phần nghe nó. Tin của runtime đi vào qua `receive`;
 * lệnh xuống runtime (chọn, cha, con) đi ra qua hàm gửi mà mỗi iframe đăng ký bằng `attach`.
 */
export class InspectStore {
  #state: InspectState = { hover: null, selected: null, measuring: false };
  #active = false;
  readonly #listeners = new Set<() => void>();
  readonly #posts = new Map<string, (message: AppMessage) => void>();

  get state(): InspectState {
    return this.#state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Chỉ chế độ Inspect nhận hover và chọn; tắt thì xoá hết (kể cả phần runtime đang giữ). */
  setActive(active: boolean): void {
    if (active === this.#active) return;
    this.#active = active;
    if (!active) {
      this.clear();
      this.setMeasuring(false);
    }
  }

  /** Đăng ký đường gửi tin xuống iframe của `frame`; gỡ đăng ký thì bỏ luôn hover và chọn thuộc frame đó. */
  attach(frame: string, post: (message: AppMessage) => void): () => void {
    this.#posts.set(frame, post);
    return () => {
      if (this.#posts.get(frame) === post) this.#posts.delete(frame);
      const { hover, selected } = this.#state;
      this.#set({ hover: hover?.frame === frame ? null : hover, selected: selected?.frame === frame ? null : selected });
    };
  }

  /** Tin hover, select, inspect của runtime. Tin khác được bỏ qua; ngoài chế độ Inspect thì bỏ hết. */
  receive(frame: string, message: RuntimeMessage): void {
    if (!this.#active) return;
    if (message.type === 'hover') {
      const { hover } = this.#state;
      if (message.target === null) {
        if (hover?.frame === frame) this.#set({ hover: null });
      } else if (!(hover?.frame === frame && hover.target.node === message.target.node && sameRect(hover.target.rect, message.target.rect))) {
        this.#set({ hover: { frame, target: message.target } });
      }
    } else if (message.type === 'select' || message.type === 'inspect') {
      const { selected } = this.#state;
      if (message.target) this.#set({ selected: { frame, info: message.target } });
      else if (selected?.frame === frame) this.#set({ selected: null });
    }
  }

  setMeasuring(measuring: boolean): void {
    this.#set({ measuring });
  }

  /** Chọn cha hoặc con đầu có `data-node` của phần tử đang chọn; không có thì runtime giữ nguyên. */
  selectRelative(direction: Direction): void {
    const { selected } = this.#state;
    if (selected) this.#posts.get(selected.frame)?.(appMessage('select-relative', { from: selected.info.node, direction }));
  }

  /** Hỏi lại runtime về phần tử đang chọn của `frame` (frame vừa nạp lại, rect và style có thể đã đổi). */
  refresh(frame: string): void {
    const { selected } = this.#state;
    if (selected?.frame === frame) this.#posts.get(frame)?.(appMessage('inspect-node', { node: selected.info.node }));
  }

  /** Bỏ hover và chọn, báo runtime bỏ phần đang giữ để đổi theme không gửi lại phần tử đã bỏ. */
  clear(): void {
    for (const post of this.#posts.values()) post(appMessage('clear', {}));
    this.#set({ hover: null, selected: null });
  }

  #set(patch: Partial<InspectState>): void {
    const next = { ...this.#state, ...patch };
    if (next.hover === this.#state.hover && next.selected === this.#state.selected && next.measuring === this.#state.measuring) return;
    this.#state = next;
    for (const listener of this.#listeners) listener();
  }
}
