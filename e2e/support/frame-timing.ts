import type { Page } from '@playwright/test';

export interface FrameStats {
  frames: number;
  periodMs: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  /** Tỉ lệ khung có delta > 2 chu kỳ (khung bị rớt). */
  jankRatio: number;
  /** Các delta rAF (ms) theo thứ tự đo, để tính tỉ lệ lỡ khung theo một chu kỳ rảnh khác (`missedRatio`). */
  deltas: number[];
}

/**
 * Đo độ mượt bằng delta giữa các requestAnimationFrame (research: không dùng LoAF vì chỉ báo khung > 50 ms).
 * Mọi cách đo nằm ở file này: nếu sau này đổi sang CDP Tracing thì chỉ sửa ở đây, test không phải viết lại.
 */
export async function recordFrames(page: Page, run: () => Promise<void>): Promise<FrameStats> {
  await page.evaluate(() => {
    const state = { deltas: [] as number[], last: 0, running: true };
    (window as unknown as { __frames: typeof state }).__frames = state;
    const tick = (time: number) => {
      if (state.last) state.deltas.push(time - state.last);
      state.last = time;
      if (state.running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await run();
  const deltas = await page.evaluate(() => {
    const state = (window as unknown as { __frames: { deltas: number[]; running: boolean } }).__frames;
    state.running = false;
    return state.deltas;
  });
  return summarise(deltas);
}

/** Chu kỳ rAF lúc rảnh (60 Hz là 16,7 ms; màn 120 Hz là 8,3 ms): làm mốc so sánh cho lúc pan/zoom. */
export async function idlePeriod(page: Page, ms = 1000): Promise<number> {
  const stats = await recordFrames(page, () => page.waitForTimeout(ms));
  return stats.medianMs;
}

export function summarise(deltas: number[]): FrameStats {
  const sorted = [...deltas].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
  const period = at(0.5);
  return {
    frames: sorted.length,
    periodMs: period,
    medianMs: period,
    p95Ms: at(0.95),
    maxMs: sorted[sorted.length - 1] ?? 0,
    deltas,
    jankRatio: sorted.length === 0 ? 0 : sorted.filter((delta) => delta > period * 2).length / sorted.length,
  };
}

/**
 * "Lỡ khung so với ngân sách 16,7 ms": tỉ lệ delta rAF vượt 1,5 lần chu kỳ rảnh (60 Hz: 16,7 ms; 100 Hz: 10 ms).
 * Dùng chu kỳ rảnh đo ngay trước đó (`idlePeriod`), không dùng trung vị của chính lần đo vì pan nặng có thể kéo trung vị lên.
 */
export function missedRatio(stats: FrameStats, idleMs: number): number {
  return stats.deltas.length === 0 ? 0 : stats.deltas.filter((delta) => delta > idleMs * 1.5).length / stats.deltas.length;
}
