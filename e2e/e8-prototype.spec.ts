import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PROJECT, WS } from './support/env.js';
import { canvasUrl, frameCenter, frameSlot, rectOf, settle, worldTransform, zoomPercent } from './support/canvas.js';
import { ensureWorkspace, projectDir, seedSample, waitForSnapshots } from './support/studio.js';

// US-50 và US-51: Prototype toàn cửa sổ (phím P, nút Chạy thử, ⌘K), chuyển màn qua data-nav, loé vùng chết, thoát về đúng camera.
const FIXED_NOW = new Date('2026-10-29T12:00:00+07:00');
const MISSING = 'prototype-thieu';

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await ensureWorkspace(WS, 'StarNest');
  await seedSample(WS, PROJECT).catch(() => undefined);
  await waitForSnapshots(WS, PROJECT);
  await waitForSnapshots(WS, PROJECT, 'dark');
  // Bản sao tạm (trong STUDIO_HOME của e2e, không đụng fixtures): S01.start trỏ tới S12, màn không tồn tại.
  await seedSample(WS, MISSING).catch(() => undefined);
  const file = join(projectDir(WS, MISSING), 'screens/S01/index.html');
  const html = await readFile(file, 'utf8');
  if (!html.includes('data-nav="S12"')) await writeFile(file, html.replace('data-nav="S02"', 'data-nav="S12"'));
  await waitForSnapshots(WS, MISSING);
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
});

const overlay = (page: Page) => page.getByTestId('proto-overlay');
const title = (page: Page) => page.getByTestId('proto-title');
const screenFrame = (page: Page) => page.frameLocator('[data-testid="proto-screen"] iframe').last();
const hints = (page: Page) => page.getByTestId('proto-hint');
const runButton = (page: Page) => page.getByRole('button', { name: /^Chạy thử/ });

async function openAt(page: Page, frame: string, project = PROJECT, extra = ''): Promise<void> {
  const centre = await frameCenter(frame, project);
  await page.goto(canvasUrl(`frame=${frame}&z=0.4&cx=${centre.x}&cy=${centre.y}${extra}`, WS, project));
  await expect(page.locator('.frame-slot').first()).toBeVisible();
  await settle(page);
}

async function openProto(page: Page, frame: string, project = PROJECT, extra = ''): Promise<void> {
  await openAt(page, frame, project, extra);
  await page.keyboard.press('p');
  await expect(overlay(page)).toBeVisible();
  await expect(title(page)).toContainText(frame === 'S07@het-gio' ? 'Hết giờ' : frame);
  await expect(screenFrame(page).locator('[data-nav]').first()).toBeVisible();
  await expect(page.getByTestId('proto-hotspot').first()).toBeAttached();
}

const camera = async (page: Page) => ({ ...(await worldTransform(page)), zoom: await zoomPercent(page), url: new URL(page.url()).searchParams.get('frame') });

/** Điểm chắc chắn là vùng chết trong khung thiết bị: góc trên trái. */
async function deadPoint(page: Page): Promise<{ x: number; y: number }> {
  const box = await rectOf(page.getByTestId('proto-device'));
  return { x: box.x + 6, y: box.y + 6 };
}

test.describe('US-50: mở và điều hướng Prototype', () => {
  test('AC mở bằng P: frame trạng thái S07@het-gio có tiêu đề là nhãn trạng thái, tỉ lệ 80% ở 1440×900 với android-medium', async ({ page }) => {
    await openProto(page, 'S07@het-gio');
    await expect(overlay(page)).toHaveAttribute('aria-modal', 'true');
    await expect(title(page)).toHaveText(/Hết giờ/);
    await expect(page.getByTestId('proto-scale')).toHaveText('80%');
  });

  test('AC mở bằng nút Chạy thử, Esc đưa focus về nút', async ({ page }) => {
    await openAt(page, 'S01');
    await runButton(page).click();
    await expect(overlay(page)).toBeVisible();
    await expect(title(page)).toContainText('S01');
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await expect(runButton(page)).toBeFocused();
  });

  test('AC chuyển màn qua data-nav, ← lùi, R về màn đầu', async ({ page }) => {
    await openProto(page, 'S01');
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await expect(title(page)).toContainText('S02');
    await screenFrame(page).locator('[data-nav="S03"]').first().click();
    await expect(title(page)).toContainText('S03');
    await page.keyboard.press('ArrowLeft');
    await expect(title(page)).toContainText('S02');
    await page.keyboard.press('r');
    await expect(title(page)).toContainText('S01');
  });

  test('AC Tab tới vùng bấm rồi Enter chuyển màn', async ({ page }) => {
    await openProto(page, 'S01');
    // Các nút của thanh điều khiển đứng trước các vùng bấm trong thứ tự Tab.
    for (let i = 0; i < 12 && !(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'proto-hotspot')); i += 1) await page.keyboard.press('Tab');
    const first = page.locator('[data-testid="proto-hotspot"]:focus');
    await expect(first).toHaveCount(1);
    const target = (await first.getAttribute('data-target')) as string;
    await page.keyboard.press('Enter');
    await expect(title(page)).toContainText(target);
  });

  test('AC màn đích thiếu: toast "S12 chưa có", vẫn ở màn cũ', async ({ page }) => {
    await openProto(page, 'S01', MISSING);
    await screenFrame(page).locator('[data-nav="S12"]').click();
    await expect(page.getByTestId('proto-toast')).toContainText('S12 chưa có');
    await expect(title(page)).toContainText('S01');
    await expect(overlay(page)).toBeVisible();
  });

  test('AC lệnh ⌘K "Chạy thử · tên luồng" mở Prototype ở màn bắt đầu của luồng', async ({ page }) => {
    await openAt(page, 'S01');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Chạy thử · Thi thử');
    await page.getByRole('option', { name: /Chạy thử · Thi thử một đề/ }).click();
    await expect(overlay(page)).toBeVisible();
    await expect(title(page)).toContainText('S06');
  });
});

test.describe('US-51: loé vùng chết', () => {
  test('AC11 bấm vùng chết: N viền gợi ý hiện rồi hết sau khoảng 400 ms', async ({ page }) => {
    await openProto(page, 'S01');
    const expected = await screenFrame(page).locator('[data-nav]').count();
    expect(expected).toBeGreaterThan(0);
    const at = await deadPoint(page);
    await page.mouse.click(at.x, at.y);
    await expect(hints(page)).toHaveCount(expected);
    await expect(title(page)).toContainText('S01');
    await expect(hints(page)).toHaveCount(0, { timeout: 1500 });
  });
});

test.describe('Thoát, Mở trên canvas, phím tắt', () => {
  test('AC13 Esc sau khi bấm trong iframe: camera và vùng chọn y hệt lúc mở', async ({ page }) => {
    await openAt(page, 'S01');
    const before = await camera(page);
    expect(before.url).toBe('S01');
    await page.keyboard.press('p');
    await expect(overlay(page)).toBeVisible();
    await expect(screenFrame(page).locator('[data-nav]').first()).toBeVisible();
    const at = await deadPoint(page);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await settle(page);
    expect(await camera(page)).toEqual(before);
    await expect(page.locator('main.canvas')).toBeFocused();
  });

  test('AC13 nút Thoát đóng lớp phủ; ← và R vẫn chạy sau khi bấm trong iframe', async ({ page }) => {
    await openProto(page, 'S01');
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await expect(title(page)).toContainText('S02');
    await screenFrame(page).locator('body').click({ position: { x: 4, y: 4 }, force: true });
    await page.keyboard.press('ArrowLeft');
    await expect(title(page)).toContainText('S01');
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await expect(title(page)).toContainText('S02');
    await screenFrame(page).locator('body').click({ position: { x: 4, y: 4 }, force: true });
    await page.keyboard.press('r');
    await expect(title(page)).toContainText('S01');
    await page.getByRole('button', { name: /^Thoát/ }).click();
    await expect(overlay(page)).toHaveCount(0);
  });

  test('AC14 Mở trên canvas: đóng lớp phủ và chọn màn đang xem', async ({ page }) => {
    await openProto(page, 'S01');
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await expect(title(page)).toContainText('S02');
    await page.getByRole('button', { name: /^Mở trên canvas/ }).click();
    await expect(overlay(page)).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.get('frame')).toBe('S02');
    await settle(page);
    const slot = await rectOf(frameSlot(page, 'S02'));
    const canvas = await rectOf(page.locator('main.canvas'));
    expect(slot.x + slot.width / 2).toBeGreaterThan(canvas.x);
    expect(slot.x + slot.width / 2).toBeLessThan(canvas.x + canvas.width);
  });

  test('AC13 phím tắt canvas bị chặn khi Prototype mở', async ({ page }) => {
    await openProto(page, 'S01');
    const before = await worldTransform(page);
    for (const key of ['v', 'i', 'c', 'h', 'n', 'm', 'Shift+0', 'Shift+1', 'Shift+2', 'ControlOrMeta+=', 'ControlOrMeta+-', 'p']) await page.keyboard.press(key);
    await expect(overlay(page)).toBeVisible();
    await expect(page.getByRole('radio', { name: /Xem/ })).toBeChecked();
    expect(await worldTransform(page)).toEqual(before);
    await expect(title(page)).toContainText('S01');
  });
});

test.describe('AC8: reduced-motion', () => {
  test('chuyển màn tức thì, không còn animation trên phần tử màn', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openProto(page, 'S01');
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await expect(title(page)).toContainText('S02');
    const running = await page.evaluate(() => [...document.querySelectorAll('[data-testid="proto-screen"]')].flatMap((element) => element.getAnimations({ subtree: true })).length);
    expect(running).toBe(0);
  });

  test('toast hiện tĩnh và viền gợi ý hiện rồi tắt', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openProto(page, 'S01', MISSING);
    await screenFrame(page).locator('[data-nav="S12"]').click();
    await expect(page.getByTestId('proto-toast')).toBeVisible();
    const animations = await page.evaluate(() => document.querySelector('[data-testid="proto-toast"]')!.getAnimations({ subtree: true }).length);
    expect(animations).toBe(0);
    const at = await deadPoint(page);
    await page.mouse.click(at.x, at.y);
    await expect(hints(page).first()).toBeVisible();
    await expect(hints(page)).toHaveCount(0, { timeout: 1500 });
  });
});

test.describe('Ảnh chụp prototype', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`prototype-default, hints, missing-target ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openProto(page, 'S01');
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`prototype-default-${scheme}.png`);

      const at = await deadPoint(page);
      await page.mouse.click(at.x, at.y);
      await expect(hints(page).first()).toBeVisible();
      await expect(page).toHaveScreenshot(`prototype-hints-${scheme}.png`);
      await expect(hints(page)).toHaveCount(0, { timeout: 1500 });
      await page.keyboard.press('Escape');

      await openProto(page, 'S01', MISSING);
      await screenFrame(page).locator('[data-nav="S12"]').click();
      await expect(page.getByTestId('proto-toast')).toBeVisible();
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`prototype-missing-target-${scheme}.png`);
    });
  }
});
