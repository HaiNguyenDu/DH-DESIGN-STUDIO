/** Hàng đợi theo khoá: việc cùng khoá chạy lần lượt, khác khoá chạy song song. Một việc lỗi không chặn việc sau. */
export class WriteQueue {
  readonly #tails = new Map<string, Promise<unknown>>();

  run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    const next = previous.then(work, work);
    const settled = next.catch(() => undefined);
    this.#tails.set(key, settled);
    void settled.then(() => {
      if (this.#tails.get(key) === settled) this.#tails.delete(key);
    });
    return next;
  }

  /** Chờ mọi việc đang xếp hàng xong. */
  async idle(): Promise<void> {
    while (this.#tails.size > 0) await Promise.all([...this.#tails.values()]);
  }
}

/** Hàng đợi dùng chung của mọi lần ghi comment, screen.json và log trong một tiến trình (core, CLI). */
export const fileQueue = new WriteQueue();
