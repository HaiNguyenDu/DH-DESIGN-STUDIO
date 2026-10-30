/** Hàng đợi việc có ưu tiên. Ưu tiên tính lúc lấy việc ra (số nhỏ chạy trước), nên đổi theo trạng thái mới nhất. */
export interface QueuedJob {
  /** Việc trùng khoá đang chờ thì được thay bằng việc mới, không chạy hai lần. */
  key: string;
}

export interface JobSchedulerOptions<J extends QueuedJob> {
  concurrency: number;
  priorityOf(job: J): number;
  run(job: J): Promise<void>;
  /** Gộp việc mới vào việc cũ cùng khoá đang chờ. Mặc định lấy việc mới. */
  merge?(queued: J, incoming: J): J;
  onChange?(): void;
}

export class JobScheduler<J extends QueuedJob> {
  readonly #options: JobSchedulerOptions<J>;
  readonly #queue = new Map<string, J>();
  #running = 0;
  #stopped = false;
  #idle: (() => void)[] = [];

  constructor(options: JobSchedulerOptions<J>) {
    this.#options = options;
  }

  /** Số việc đang chờ (chưa chạy). */
  get waiting(): number {
    return this.#queue.size;
  }

  get running(): number {
    return this.#running;
  }

  enqueue(job: J): void {
    this.enqueueMany([job]);
  }

  /** Đưa nhiều việc vào hàng đợi rồi mới lấy việc ra, để việc đầu tiên được chọn theo ưu tiên trên cả lô. */
  enqueueMany(jobs: readonly J[]): void {
    if (this.#stopped || jobs.length === 0) return;
    for (const job of jobs) {
      const queued = this.#queue.get(job.key);
      // Map giữ thứ tự chèn đầu tiên của khoá, nên việc thay thế không mất lượt.
      this.#queue.set(job.key, queued && this.#options.merge ? this.#options.merge(queued, job) : job);
    }
    this.#options.onChange?.();
    this.#pump();
  }

  /** Xoá việc đang chờ, chờ việc đang chạy xong. */
  async stop(): Promise<void> {
    this.#stopped = true;
    this.#queue.clear();
    await this.idle();
  }

  idle(): Promise<void> {
    if (this.#running === 0 && this.#queue.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }

  #next(): J | undefined {
    let best: J | undefined;
    let bestPriority = Infinity;
    for (const job of this.#queue.values()) {
      const priority = this.#options.priorityOf(job);
      if (priority < bestPriority) {
        best = job;
        bestPriority = priority;
      }
    }
    return best;
  }

  #pump(): void {
    while (this.#running < this.#options.concurrency) {
      const job = this.#next();
      if (!job) break;
      this.#queue.delete(job.key);
      this.#running += 1;
      this.#options.onChange?.();
      void this.#options.run(job).then(
        () => this.#finish(),
        () => this.#finish(),
      );
    }
    if (this.#running === 0 && this.#queue.size === 0) this.#flushIdle();
  }

  #finish(): void {
    this.#running -= 1;
    this.#options.onChange?.();
    this.#pump();
  }

  #flushIdle(): void {
    for (const resolve of this.#idle.splice(0)) resolve();
  }
}
