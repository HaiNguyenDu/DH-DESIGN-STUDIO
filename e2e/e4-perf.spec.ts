import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { REPO, WS } from './support/env.js';
import { canvasCenter, canvasUrl, settle, zoomPercent } from './support/canvas.js';
import { idlePeriod, recordFrames } from './support/frame-timing.js';
import { ensureWorkspace, projectDir, request, waitForSnapshots } from './support/studio.js';

// Hiệu năng canvas với perf-project (60 frame): pan/zoom giữ ~60 fps, đo bằng delta rAF.
// Mặc định chạy Chromium headless (rAF 60 Hz). Đo đúng như research: `PERF_CHROME=1 npm run test:e2e -- e4-perf` dùng Chrome có giao diện.
const PERF = 'perf-project';
const run = promisify(execFile);

test.use(process.env['PERF_CHROME'] ? { channel: 'chrome', headless: false } : {});

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await ensureWorkspace(WS, 'StarNest');
  await run('node', [`${REPO}/scripts/gen-perf-project.mjs`, projectDir(WS, PERF)]);
  await waitFor60();
  await waitForSnapshots(WS, PERF);
});

async function waitFor60(): Promise<void> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const canvas = await request<{ pages: Array<{ frames: unknown[] }> }>('GET', `/api/projects/${WS}/${PERF}/canvas`);
    if (canvas.status === 200 && canvas.json.pages.reduce((sum, page) => sum + page.frames.length, 0) >= 60) return;
    if (Date.now() > deadline) throw new Error('perf-project chưa đủ 60 frame');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

test.describe('perf-project 60 frame', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(canvasUrl('', WS, PERF));
    await expect(page.locator('.frame-slot')).toHaveCount(60);
    await settle(page);
  });

  const gesture = async (page: import('@playwright/test').Page, kind: 'pan' | 'zoom', ms = 2500) => {
    const centre = await canvasCenter(page);
    await page.mouse.move(centre.x, centre.y);
    const end = Date.now() + ms;
    let step = 0;
    if (kind === 'zoom') await page.keyboard.down('Control');
    while (Date.now() < end) {
      step += 1;
      if (kind === 'pan') await page.mouse.wheel(Math.sin(step / 15) * 30, Math.cos(step / 15) * 30);
      else await page.mouse.wheel(0, Math.sin(step / 20) * 40);
    }
    if (kind === 'zoom') await page.keyboard.up('Control');
  };

  for (const [name, kind, startZoom] of [
    ['pan khi xem toàn bộ (ảnh chụp, 60 frame)', 'pan', null],
    ['zoom khi xem toàn bộ (ảnh chụp, 60 frame)', 'zoom', null],
    ['pan ở 40% (iframe thật, tối đa 8)', 'pan', 0.4],
  ] as const) {
    test(`${name}: p95 delta rAF trong 1,5 lần chu kỳ, rớt khung ≤ 5%`, async ({ page }, info) => {
      if (startZoom) {
        await page.keyboard.press('Shift+Digit1');
        await settle(page);
        const centre = await canvasCenter(page);
        await page.mouse.move(centre.x, centre.y);
        await page.keyboard.down('Control');
        for (let i = 0; i < 40 && (await zoomPercent(page)) < startZoom * 100; i += 1) await page.mouse.wheel(0, -40);
        await page.keyboard.up('Control');
        await settle(page);
      }
      const period = await idlePeriod(page);
      const stats = await recordFrames(page, () => gesture(page, kind));
      const line = `${name}: ${stats.frames} khung, chu kỳ rảnh ${period.toFixed(1)} ms, trung vị ${stats.medianMs.toFixed(1)}, p95 ${stats.p95Ms.toFixed(1)}, max ${stats.maxMs.toFixed(1)}, rớt ${(stats.jankRatio * 100).toFixed(1)}%`;
      console.log(line);
      info.annotations.push({ type: 'frame-timing', description: line });
      expect(stats.frames).toBeGreaterThan(60);
      expect(stats.p95Ms, line).toBeLessThanOrEqual(period * 1.5);
      expect(stats.jankRatio, line).toBeLessThanOrEqual(0.05);
      if (startZoom) expect(await page.locator('iframe').count()).toBeLessThanOrEqual(8);
    });
  }
});
