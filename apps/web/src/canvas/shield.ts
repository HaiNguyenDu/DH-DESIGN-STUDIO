import type { Scheduler } from './camera-store.js';
import type { PinchPhase } from './gestures.js';

/** Cú chụm không có sự kiện nào bấy nhiêu ms thì coi là xong (docs/04 mục 3.4). */
export const SHIELD_IDLE_MS = 200;

type Timers = Pick<Scheduler, 'setTimer' | 'clearTimer'>;

const browserTimers: Timers = { setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };

/**
 * Lớp chắn iframe trong lúc chụm: ở Inspect và Góp ý, iframe nhận con trỏ, nhưng một cú chụm đang diễn ra phải
 * để canvas nhận sự kiện tới khi xong. Bật ở sự kiện đầu của cú chụm, tắt ở `end` hoặc khi `SHIELD_IDLE_MS` không có sự kiện.
 */
export class PinchShield {
  #active = false;
  #timer: unknown;
  readonly #setActive: (active: boolean) => void;
  readonly #scheduler: Timers;

  constructor(setActive: (active: boolean) => void, scheduler: Timers = browserTimers) {
    this.#setActive = setActive;
    this.#scheduler = scheduler;
  }

  get active(): boolean {
    return this.#active;
  }

  pinch(phase: PinchPhase): void {
    this.#scheduler.clearTimer(this.#timer);
    if (phase === 'end') {
      this.#release();
      return;
    }
    if (!this.#active) {
      this.#active = true;
      this.#setActive(true);
    }
    this.#timer = this.#scheduler.setTimer(() => this.#release(), SHIELD_IDLE_MS);
  }

  dispose(): void {
    this.#scheduler.clearTimer(this.#timer);
  }

  #release(): void {
    if (!this.#active) return;
    this.#active = false;
    this.#setActive(false);
  }
}
