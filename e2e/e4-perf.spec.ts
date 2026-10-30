import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { E2E_HOME, REPO, WS } from './support/env.js';
import { canvasCenter, canvasUrl, settle, worldTransform, zoomPercent } from './support/canvas.js';
import { idlePeriod, missedRatio, recordFrames } from './support/frame-timing.js';
import { ensureWorkspace, projectDir, request, waitFor, waitForSnapshots } from './support/studio.js';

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
  // Cả hai theme: nếu thiếu theme tối thì server khởi động lại sẽ render nốt (đúng hành vi), làm hỏng phép đo cache.
  await waitForSnapshots(WS, PERF);
  await waitForSnapshots(WS, PERF, 'dark');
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

test.describe('perf-project: trace liên tục 10 s trộn pan và chụm', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(canvasUrl('', WS, PERF));
    await expect(page.locator('.frame-slot')).toHaveCount(60);
    await settle(page);
  });

  test('10 s: pan, chụm vào 40% (iframe thật), pan ở 40%, chụm ra; tỉ lệ khung lỡ (> 1,5 chu kỳ rảnh) < 5%', async ({ page }, info) => {
    test.setTimeout(60_000);
    const period = await idlePeriod(page, 1500);
    const centre = await canvasCenter(page);
    const TOTAL = 10_000;
    let maxIframes = 0;
    let sawLive = false;
    const sampleIframes = async () => {
      const count = await page.locator('iframe').count();
      maxIframes = Math.max(maxIframes, count);
      if (count > 0) sawLive = true;
    };
    // Zoom hiện tại của camera (không chờ camera đứng yên như ô zoom ở thanh trên).
    const scale = async () => (await worldTransform(page)).scale;

    const stats = await recordFrames(page, async () => {
      const start = Date.now();
      const elapsed = () => Date.now() - start;
      await page.mouse.move(centre.x, centre.y);
      // 0 đến 2,5 s: pan khi xem toàn bộ (ảnh chụp).
      for (let step = 0; elapsed() < 2500; step += 1) await page.mouse.wheel(Math.sin(step / 15) * 30, Math.cos(step / 15) * 30);
      // 2,5 đến 5 s: chụm vào tới ~40% (Control + wheel), rồi để camera đứng yên một nhịp để iframe thật được gắn.
      await page.keyboard.down('Control');
      for (let step = 0; elapsed() < 4500; step += 1) {
        const current = await scale();
        if (current >= 0.4) break;
        await page.mouse.wheel(0, current < 0.3 ? -25 : -6);
      }
      await page.keyboard.up('Control');
      await page.waitForTimeout(Math.max(0, 5000 - elapsed()));
      await sampleIframes();
      // 5 đến 8 s: pan ở 40% với iframe thật.
      for (let step = 0; elapsed() < 8000; step += 1) {
        await page.mouse.wheel(Math.sin(step / 12) * 30, Math.cos(step / 12) * 30);
        if (step % 25 === 0) await sampleIframes();
      }
      // 8 đến 10 s: chụm ra rồi pan.
      await page.keyboard.down('Control');
      for (let step = 0; elapsed() < 9000; step += 1) await page.mouse.wheel(0, 25);
      await page.keyboard.up('Control');
      for (let step = 0; elapsed() < TOTAL; step += 1) await page.mouse.wheel(Math.sin(step / 15) * 30, Math.cos(step / 15) * 30);
    });
    const missed = missedRatio(stats, period);
    const line = `trace 10 s: ${stats.frames} khung, chu kỳ rảnh ${period.toFixed(1)} ms, p95 ${stats.p95Ms.toFixed(1)}, max ${stats.maxMs.toFixed(1)}, lỡ khung ${(missed * 100).toFixed(1)}%, iframe tối đa ${maxIframes}`;
    console.log(line);
    info.annotations.push({ type: 'frame-timing', description: line });
    expect(sawLive, 'đoạn ở 40% phải có iframe thật').toBe(true);
    expect(stats.frames).toBeGreaterThan(300);
    expect(maxIframes).toBeLessThanOrEqual(8);
    expect(missed, line).toBeLessThan(0.05);
  });
});

test.describe('perf-project: mở project đã có cache', () => {
  test('khởi động lại server với cùng STUDIO_HOME: mọi ảnh trong vùng nhìn sẵn sàng < 1,5 s, không render lại (không có frame.snapshot mới trong 2 s đầu)', async ({ page }) => {
    test.setTimeout(60_000);
    // `.studio` (ảnh, checks, nodes) đã có trên đĩa vì beforeAll chờ đủ ảnh. Server khởi động lại giữ nguyên STUDIO_HOME.
    const boots = async () => Number(await readFile(`${E2E_HOME}.boots`, 'utf8'));
    const before = await boots();
    const renders = async () => Number(await readFile(`${E2E_HOME}.renders`, 'utf8').catch(() => '0'));
    const rendersBefore = await renders();
    process.kill(Number(await readFile(`${E2E_HOME}.pid`, 'utf8')), 'SIGUSR2');
    await waitFor(async () => (await boots().catch(() => before)) > before, { timeoutMs: 30_000 });
    await waitFor(async () => (await request('GET', `/api/projects/${WS}/${PERF}/canvas`).catch(() => ({ status: 0 }))).status === 200, { timeoutMs: 30_000 });

    let snapshotEvents = 0;
    page.on('websocket', (socket) => socket.on('framereceived', (event) => {
      if (String(event.payload).includes('frame.snapshot')) snapshotEvents += 1;
    }));
    await page.setViewportSize({ width: 1440, height: 900 });
    const started = Date.now();
    await page.goto(canvasUrl('', WS, PERF));
    await page.waitForFunction(() => {
      const canvas = document.querySelector('main.canvas')?.getBoundingClientRect();
      if (!canvas) return false;
      const slots = [...document.querySelectorAll('.frame-slot')].filter((slot) => {
        const box = slot.getBoundingClientRect();
        return box.right > canvas.left && box.left < canvas.right && box.bottom > canvas.top && box.top < canvas.bottom;
      });
      return slots.length > 0 && slots.every((slot) => {
        const image = slot.querySelector('img');
        return !!image && image.complete && image.naturalWidth > 0;
      });
    }, undefined, { timeout: 10_000, polling: 'raf' });
    const elapsed = Date.now() - started;
    console.log(`mở có cache: ${elapsed} ms`);
    expect(elapsed).toBeLessThan(1500);
    await page.waitForTimeout(Math.max(0, 2000 - elapsed));
    expect(await renders(), 'renderer không được gọi lại cho ảnh đã có').toBe(rendersBefore);
    expect(snapshotEvents, 'không có frame.snapshot mới trong 2 s đầu').toBe(0);
  });
});
