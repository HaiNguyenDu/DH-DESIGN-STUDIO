import type { Camera } from './camera.js';

/** Đứng yên bấy nhiêu ms thì coi là xong một đợt chuyển động (docs/04 mục 3.2). */
export const SETTLE_MS = 150;

export interface Scheduler {
  raf: (fn: () => void) => unknown;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
}

const browserScheduler = (): Scheduler => ({
  raf: (fn) => requestAnimationFrame(fn),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
});

/**
 * Giữ camera ngoài React. Mỗi lần đổi, mọi `onFrame` chạy một lần trong requestAnimationFrame kế tiếp (ghi thẳng
 * `style.transform`, vẽ overlay); `onSettle` chạy khi camera đứng yên `SETTLE_MS` để React cập nhật minimap, URL, mức chi tiết.
 */
export class CameraStore {
  #camera: Camera;
  #dirty = false;
  #queued = false;
  #moving = false;
  #settleTimer: unknown;
  readonly #frame = new Set<(camera: Camera) => void>();
  readonly #settle = new Set<(camera: Camera) => void>();
  readonly #motion = new Set<(moving: boolean) => void>();
  readonly #scheduler: Scheduler;

  constructor(initial: Camera, scheduler: Scheduler = browserScheduler()) {
    this.#camera = initial;
    this.#scheduler = scheduler;
  }

  get camera(): Camera {
    return this.#camera;
  }

  get moving(): boolean {
    return this.#moving;
  }

  set(next: Camera): void {
    const same = next.x === this.#camera.x && next.y === this.#camera.y && next.z === this.#camera.z;
    if (same && !this.#queued) {
      this.#armSettle();
      return;
    }
    this.#camera = next;
    this.#dirty = true;
    if (!this.#moving) {
      this.#moving = true;
      for (const listener of this.#motion) listener(true);
    }
    this.#armSettle();
    if (!this.#queued) {
      this.#queued = true;
      this.#scheduler.raf(() => this.#flush());
    }
  }

  onFrame(listener: (camera: Camera) => void): () => void {
    this.#frame.add(listener);
    return () => this.#frame.delete(listener);
  }

  onSettle(listener: (camera: Camera) => void): () => void {
    this.#settle.add(listener);
    return () => this.#settle.delete(listener);
  }

  /** Đổi giữa chuyển động và đứng yên (để bật/tắt `will-change`). */
  onMotion(listener: (moving: boolean) => void): () => void {
    this.#motion.add(listener);
    return () => this.#motion.delete(listener);
  }

  dispose(): void {
    this.#scheduler.clearTimer(this.#settleTimer);
    this.#frame.clear();
    this.#settle.clear();
    this.#motion.clear();
  }

  #flush(): void {
    this.#queued = false;
    if (!this.#dirty) return;
    this.#dirty = false;
    for (const listener of this.#frame) listener(this.#camera);
  }

  #armSettle(): void {
    this.#scheduler.clearTimer(this.#settleTimer);
    this.#settleTimer = this.#scheduler.setTimer(() => {
      this.#moving = false;
      for (const listener of this.#motion) listener(false);
      for (const listener of this.#settle) listener(this.#camera);
    }, SETTLE_MS);
  }
}
