import { expect, test } from '@playwright/test';
import { PROJECT, WS } from './support/env.js';
import { canvasCenter, frameCenter, frameSlot, gotoView, rectOf, settle, zoomPercent } from './support/canvas.js';
import { ensureWorkspace, seedSample } from './support/studio.js';

// WebKit của Playwright không sinh được cử chỉ thật (chỉ có `GestureEvent` trong window): test logic bằng sự kiện
// gesture* tổng hợp. Chụm ngón thật trên Safari kiểm bằng checklist tay (docs/05).
test.beforeAll(async () => {
  await ensureWorkspace(WS, 'StarNest');
  await seedSample(WS, PROJECT).catch(() => undefined);
});

async function dispatchGesture(page: import('@playwright/test').Page, type: 'gesturestart' | 'gesturechange' | 'gestureend', scale: number, at: { x: number; y: number }) {
  return page.evaluate(
    ([name, value, x, y]) => {
      const canvas = document.querySelector('main.canvas') as HTMLElement;
      const event = new Event(name as string, { bubbles: true, cancelable: true }) as Event & { scale: number; clientX: number; clientY: number };
      Object.assign(event, { scale: value, clientX: x, clientY: y });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    },
    [type, scale, at.x, at.y] as const,
  );
}

test('WebKit có GestureEvent; gesturestart/change/end tổng hợp zoom quanh điểm gesture và chặn zoom trang', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const centre = await frameCenter('S07');
  await gotoView(page, 0.5, centre.x, centre.y);
  expect(await page.evaluate(() => 'GestureEvent' in window)).toBe(true);

  const target = frameSlot(page, 'S07');
  const before = await rectOf(target);
  const point = { x: before.x + before.width * 0.25, y: before.y + before.height * 0.35 };
  expect(await dispatchGesture(page, 'gesturestart', 1, point)).toBe(true);
  expect(await dispatchGesture(page, 'gesturechange', 1.5, point)).toBe(true);
  await settle(page);
  expect(await zoomPercent(page)).toBe(75);
  const after = await rectOf(target);
  expect(after.width / before.width).toBeCloseTo(1.5, 1);
  expect((point.x - after.x) / after.width).toBeCloseTo(0.25, 2);
  expect((point.y - after.y) / after.height).toBeCloseTo(0.35, 2);

  // z2 = zStart · scale: gesturechange tiếp theo tính từ zoom lúc bắt đầu, không cộng dồn.
  await dispatchGesture(page, 'gesturechange', 2, point);
  await settle(page);
  expect(await zoomPercent(page)).toBe(100);
  expect(await dispatchGesture(page, 'gestureend', 2, point)).toBe(true);

  // Zoom luôn bị kẹp.
  await dispatchGesture(page, 'gesturestart', 1, point);
  await dispatchGesture(page, 'gesturechange', 1000, point);
  await settle(page);
  expect(await zoomPercent(page)).toBe(800);
  await dispatchGesture(page, 'gestureend', 1000, point);
});

test('WebKit: cuộn thường pan, Space + kéo pan, phím tắt ⇧1 vừa tất cả', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const centre = await frameCenter('S07');
  await gotoView(page, 0.5, centre.x, centre.y);
  const target = frameSlot(page, 'S07');
  const start = await rectOf(target);
  const middle = await canvasCenter(page);
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel(30, 70);
  await settle(page);
  const moved = await rectOf(target);
  expect(moved.x - start.x).toBeCloseTo(-30, 0);
  expect(moved.y - start.y).toBeCloseTo(-70, 0);

  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(middle.x + 90, middle.y + 40, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await settle(page);
  const dragged = await rectOf(target);
  expect(dragged.x - moved.x).toBeCloseTo(90, 0);

  await page.keyboard.press('Shift+Digit1');
  await settle(page);
  expect(await zoomPercent(page)).toBeLessThan(35);
});
