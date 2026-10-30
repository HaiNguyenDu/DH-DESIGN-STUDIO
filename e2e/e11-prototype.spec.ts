import { expect, test, type Page } from '@playwright/test';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PROJECT, WS } from './support/env.js';
import { canvasUrl, frameCenter, frameSlot, rectOf, settle, worldTransform, zoomPercent, type WorldTransform } from './support/canvas.js';
import { ensureWorkspace, projectDir, request, seedSample, waitFor, waitForSnapshots } from './support/studio.js';

// US-50 và US-51 (E11): Prototype toàn cửa sổ (phím P, nút Chạy thử, ⌘K), chuyển màn qua data-nav, loé vùng chết, thoát về đúng camera.
const FIXED_NOW = new Date('2026-10-29T12:00:00+07:00');
/** Bản chép trong STUDIO_HOME của e2e (không đụng fixtures): S01.start trỏ S12 (màn không có), luồng đầu bắt đầu ở S03. */
const MISSING = 'prototype-e11';
/** Bản chép không có flows/flows.json. */
const NO_FLOWS = 'prototype-e11-no-flows';

test.beforeAll(async () => {
  test.setTimeout(240_000);
  await ensureWorkspace(WS, 'StarNest');
  await seedSample(WS, PROJECT).catch(() => undefined);
  await waitForSnapshots(WS, PROJECT);
  await waitForSnapshots(WS, PROJECT, 'dark');

  await seedSample(WS, MISSING).catch(() => undefined);
  const screen = join(projectDir(WS, MISSING), 'screens/S01/index.html');
  const html = await readFile(screen, 'utf8');
  if (!html.includes('data-nav="S12"')) await writeFile(screen, html.replace('data-nav="S02"', 'data-nav="S12"'));
  const flowsFile = join(projectDir(WS, MISSING), 'flows/flows.json');
  const flows = JSON.parse(await readFile(flowsFile, 'utf8')) as { flows: Array<{ id: string; start: string }> };
  if (flows.flows[0]?.start !== 'S03') {
    flows.flows.unshift({ ...flows.flows[0]!, id: 'e11-home', start: 'S03' });
    await writeFile(flowsFile, `${JSON.stringify(flows, null, 2)}\n`);
  }
  await waitFor(async () => (await request<{ flows?: Array<{ start: string }> }>('GET', `/api/projects/${WS}/${MISSING}/canvas`)).json.flows?.[0]?.start === 'S03');
  await waitForSnapshots(WS, MISSING);

  await seedSample(WS, NO_FLOWS).catch(() => undefined);
  await rm(join(projectDir(WS, NO_FLOWS), 'flows'), { recursive: true, force: true });
  await waitFor(async () => !(await request<{ flows?: unknown[] }>('GET', `/api/projects/${WS}/${NO_FLOWS}/canvas`)).json.flows?.length);
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
});

const overlay = (page: Page) => page.getByTestId('proto-overlay');
const title = (page: Page) => page.getByTestId('proto-title');
const screenFrame = (page: Page) => page.frameLocator('[data-testid="proto-screen"] iframe').last();
const hints = (page: Page) => screenFrame(page).locator('[data-nav][data-studio-hint]');
const runButton = (page: Page) => page.getByRole('button', { name: /^Chạy thử/ });

/** Mở canvas; có `frame` thì chọn frame đó và đặt camera vào giữa nó. */
async function openAt(page: Page, frame: string | null, project = PROJECT, extra = ''): Promise<void> {
  const centre = await frameCenter(frame ?? 'S01', project);
  await page.goto(canvasUrl(`${frame ? `frame=${frame}&` : ''}z=0.4&cx=${centre.x}&cy=${centre.y}${extra}`, WS, project));
  await expect(page.locator('.frame-slot').first()).toBeVisible();
  await settle(page);
}

async function waitScreen(page: Page): Promise<void> {
  await expect(screenFrame(page).locator('[data-nav]').first()).toBeVisible();
  await expect(page.getByTestId('proto-hotspot').first()).toBeAttached();
}

async function openProto(page: Page, frame: string | null, project = PROJECT): Promise<void> {
  await openAt(page, frame, project);
  await page.keyboard.press('p');
  await expect(overlay(page)).toBeVisible();
  if (frame) await expect(title(page)).toContainText(frame === 'S07@het-gio' ? 'Hết giờ' : frame);
  await waitScreen(page);
}

/** Chờ màn mới đứng yên (không còn màn nào đang vào/ra hay chờ). */
async function screenSettled(page: Page, code: string): Promise<void> {
  await expect(title(page)).toContainText(code);
  await expect(page.locator('[data-testid="proto-screen"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="proto-screen"]')).toHaveAttribute('data-phase', 'current');
  await waitScreen(page);
}

/** Điểm chắc chắn là vùng chết trong khung thiết bị: góc trên trái. */
async function deadPoint(page: Page): Promise<{ x: number; y: number }> {
  const box = await rectOf(page.getByTestId('proto-device'));
  return { x: box.x + 6, y: box.y + 6 };
}

function expectSameCamera(after: WorldTransform, before: WorldTransform): void {
  const detail = JSON.stringify({ before, after });
  expect(Math.abs(after.x - before.x), detail).toBeLessThan(0.5);
  expect(Math.abs(after.y - before.y), detail).toBeLessThan(0.5);
  expect(Math.abs(after.scale - before.scale), detail).toBeLessThan(0.0005);
}

interface TransitionProbe {
  phases: string[];
  samples: { width: number; duration?: number; mid?: number; midAt?: number; midTime?: number; end?: number; endAt?: number } | null;
}

/**
 * Ghi các pha của màn và transform của màn đang vào lúc 120 ms và 300 ms, mốc 0 là khi animation thật sự chạy (`animation.ready`).
 * `clock`: hẹn giờ bằng setTimeout (không rAF). `seek`: dừng animation thật rồi tua `currentTime` tới 120 và 300 ms, dùng cho WebKit headless:
 * ở đó animation bắt đầu trễ gần 100 ms và timer trễ thêm khoảng 100 ms nên đo theo đồng hồ không ổn định.
 */
async function probeTransition(page: Page, mode: 'clock' | 'seek'): Promise<void> {
  await page.evaluate((mode) => {
    const probe: TransitionProbe = { phases: [], samples: null };
    (window as unknown as { __proto: TransitionProbe }).__proto = probe;
    const clip = document.querySelector('.proto__clip') as HTMLElement;
    const observer = new MutationObserver(() => {
      for (const element of clip.querySelectorAll<HTMLElement>('[data-testid="proto-screen"]')) {
        const phase = element.getAttribute('data-phase') ?? '';
        if (probe.phases[probe.phases.length - 1] !== phase) probe.phases.push(phase);
        if (phase !== 'entering' || probe.samples) continue;
        const samples: NonNullable<TransitionProbe['samples']> = { width: element.getBoundingClientRect().width };
        probe.samples = samples;
        const animation = element.getAnimations()[0];
        if (!animation) continue;
        samples.duration = Number(animation.effect?.getComputedTiming().duration);
        const read = () => new DOMMatrix(getComputedStyle(element).transform).e;
        if (mode === 'seek') {
          animation.pause();
          animation.currentTime = 120;
          samples.mid = read();
          samples.midAt = 120;
          samples.midTime = Number(animation.currentTime);
          animation.currentTime = 300;
          samples.end = read();
          samples.endAt = 300;
          animation.finish();
          continue;
        }
        void animation.ready.then(() => {
          const start = performance.now();
          setTimeout(() => {
            samples.mid = read();
            samples.midAt = performance.now() - start;
            samples.midTime = Number(animation.currentTime);
          }, 120);
          setTimeout(() => {
            samples.end = read();
            samples.endAt = performance.now() - start;
          }, 300);
        });
      }
    });
    observer.observe(clip, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-phase'] });
  }, mode);
}

const readProbe = (page: Page) => page.evaluate(() => (window as unknown as { __proto: TransitionProbe }).__proto);

test.describe('US-50 mở prototype', () => {
  test('US-50 mở prototype: có frame chọn thì mở ở frame đó (S07@het-gio, tiêu đề là nhãn trạng thái, tỉ lệ 83% ở 1440×900)', async ({ page }) => {
    await openProto(page, 'S07@het-gio');
    await expect(overlay(page)).toHaveAttribute('aria-modal', 'true');
    await expect(title(page)).toHaveText(/Hết giờ/);
    await expect(page.getByTestId('proto-scale')).toHaveText('83%');
  });

  test('US-50 mở prototype: không chọn frame thì mở ở start của luồng đầu trong flows.json', async ({ page }) => {
    await openAt(page, null, MISSING);
    expect(new URL(page.url()).searchParams.get('frame')).toBeNull();
    await page.keyboard.press('p');
    await expect(overlay(page)).toBeVisible();
    await expect(title(page)).toContainText('S03');
  });

  test('US-50 mở prototype: không chọn frame và không có flows thì mở ở frame đầu', async ({ page }) => {
    await openAt(page, null, NO_FLOWS);
    await page.keyboard.press('p');
    await expect(overlay(page)).toBeVisible();
    await expect(title(page)).toContainText('S01');
  });

  test('US-50 mở prototype: nút Chạy thử, Esc đưa focus về nút', async ({ page }) => {
    await openAt(page, 'S01');
    await runButton(page).click();
    await expect(overlay(page)).toBeVisible();
    await expect(title(page)).toContainText('S01');
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await expect(runButton(page)).toBeFocused();
  });

  test('US-50 mở prototype: lệnh ⌘K "Chạy thử · tên luồng" mở ở màn bắt đầu của luồng', async ({ page }) => {
    await openAt(page, 'S01');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Chạy thử · Thi thử');
    await page.getByRole('option', { name: /Chạy thử · Thi thử một đề/ }).click();
    await expect(overlay(page)).toBeVisible();
    await expect(title(page)).toContainText('S06');
  });

  test('US-50 mở prototype: phím tắt canvas bị chặn khi lớp phủ mở', async ({ page }) => {
    await openProto(page, 'S01');
    const before = await worldTransform(page);
    for (const key of ['v', 'i', 'c', 'h', 'n', 'm', 'Shift+0', 'Shift+1', 'Shift+2', 'ControlOrMeta+=', 'ControlOrMeta+-', 'p']) await page.keyboard.press(key);
    await expect(overlay(page)).toBeVisible();
    await expect(page.getByRole('radio', { name: /Xem/ })).toBeChecked();
    expect(await worldTransform(page)).toEqual(before);
    await expect(title(page)).toContainText('S01');
  });
});

test.describe('US-50 chuyển màn', () => {
  test('US-50 chuyển màn: slide 240 ms, ~120 ms màn mới đang giữa đường, 300 ms đã tới đích', async ({ page, browserName }) => {
    await openProto(page, 'S01');
    await probeTransition(page, browserName === 'webkit' ? 'seek' : 'clock');
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await screenSettled(page, 'S02');
    await expect.poll(async () => (await readProbe(page)).samples?.end !== undefined).toBe(true);
    const probe = await readProbe(page);
    const samples = probe.samples!;
    const detail = JSON.stringify(probe);
    expect(samples.duration, detail).toBe(240);
    // Lúc ~120 ms animation còn chạy (thời điểm trên dòng thời gian của nó < 240 ms) và màn mới đi từ translateX(100%) về 0 nằm hẳn giữa hai đầu.
    expect(samples.midTime!, detail).toBeGreaterThan(0);
    expect(samples.midTime!, detail).toBeLessThan(240);
    const progress = 1 - samples.mid! / samples.width;
    expect(progress, detail).toBeGreaterThan(0.02);
    expect(progress, detail).toBeLessThan(0.98);
    expect(Math.abs(samples.end!), detail).toBeLessThan(0.5);
    expect(probe.phases, detail).toContain('leaving');
  });

  test('US-50 chuyển màn: Tab tới vùng bấm rồi Enter chuyển màn', async ({ page, browserName }) => {
    await openProto(page, 'S01');
    // WebKit mặc định không đưa Tab tới nút (giống Safari khi tắt "Full Keyboard Access"); Alt+Tab thì có.
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    // Các nút của thanh điều khiển đứng trước các vùng bấm trong thứ tự Tab.
    for (let i = 0; i < 12 && !(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'proto-hotspot')); i += 1) await page.keyboard.press(tab);
    const first = page.locator('[data-testid="proto-hotspot"]:focus');
    await expect(first).toHaveCount(1);
    const target = (await first.getAttribute('data-target')) as string;
    await page.keyboard.press('Enter');
    await expect(title(page)).toContainText(target);
  });

  test('US-50 chuyển màn: reduced-motion thì chuyển tức thì, không có pha entering/leaving và không còn animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openProto(page, 'S01');
    await probeTransition(page, 'clock');
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await screenSettled(page, 'S02');
    const probe = await readProbe(page);
    expect(probe.phases, JSON.stringify(probe)).not.toContain('entering');
    expect(probe.phases, JSON.stringify(probe)).not.toContain('leaving');
    const state = await page.evaluate(() => {
      const element = document.querySelector('[data-testid="proto-screen"]') as HTMLElement;
      return { transform: getComputedStyle(element).transform, animations: element.getAnimations({ subtree: true }).length };
    });
    expect(state).toEqual({ transform: 'none', animations: 0 });
  });
});

test.describe('US-50 phím ← R Esc', () => {
  test('US-50 phím ← R Esc: ← lùi, R về màn đầu, Esc trả camera và vùng chọn (lệch < 0,5 px)', async ({ page }) => {
    await openAt(page, 'S01');
    const before = await worldTransform(page);
    const zoom = await zoomPercent(page);
    await page.keyboard.press('p');
    await expect(overlay(page)).toBeVisible();
    await waitScreen(page);
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await screenSettled(page, 'S02');
    await screenFrame(page).locator('[data-nav="S03"]').first().click();
    await screenSettled(page, 'S03');
    await page.keyboard.press('ArrowLeft');
    await screenSettled(page, 'S02');
    await page.keyboard.press('r');
    await screenSettled(page, 'S01');
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await settle(page);
    expectSameCamera(await worldTransform(page), before);
    expect(await zoomPercent(page)).toBe(zoom);
    expect(new URL(page.url()).searchParams.get('frame')).toBe('S01');
    await expect(page.getByTestId('selection-ring')).toBeVisible();
  });

  test('US-50 phím ← R Esc: focus trong iframe, phím vẫn chạy và Esc trả camera (lệch < 0,5 px)', async ({ page }) => {
    await openAt(page, 'S01');
    const before = await worldTransform(page);
    await page.keyboard.press('p');
    await expect(overlay(page)).toBeVisible();
    await waitScreen(page);
    const focusInFrame = async () => {
      await screenFrame(page).locator('body').click({ position: { x: 4, y: 4 }, force: true });
      await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');
    };
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await screenSettled(page, 'S02');
    await focusInFrame();
    await page.keyboard.press('ArrowLeft');
    await screenSettled(page, 'S01');
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await screenSettled(page, 'S02');
    await focusInFrame();
    await page.keyboard.press('r');
    await screenSettled(page, 'S01');
    await focusInFrame();
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await settle(page);
    expectSameCamera(await worldTransform(page), before);
    expect(new URL(page.url()).searchParams.get('frame')).toBe('S01');
    await expect(page.locator('main.canvas')).toBeFocused();
  });

  test('US-50 phím ← R Esc: nút Thoát đóng lớp phủ; Mở trên canvas chọn màn đang xem', async ({ page }) => {
    await openProto(page, 'S01');
    await page.getByRole('button', { name: /^Thoát/ }).click();
    await expect(overlay(page)).toHaveCount(0);

    await page.keyboard.press('p');
    await waitScreen(page);
    await screenFrame(page).locator('[data-nav="S02"]').click();
    await screenSettled(page, 'S02');
    await page.getByRole('button', { name: /^Mở trên canvas/ }).click();
    await expect(overlay(page)).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.get('frame')).toBe('S02');
    await settle(page);
    const slot = await rectOf(frameSlot(page, 'S02'));
    const canvas = await rectOf(page.locator('main.canvas'));
    expect(slot.x + slot.width / 2).toBeGreaterThan(canvas.x);
    expect(slot.x + slot.width / 2).toBeLessThan(canvas.x + canvas.width);
  });
});

test.describe('US-50 đích thiếu', () => {
  test('US-50 đích thiếu: data-nav="S12" hiện toast "S12 chưa có", vẫn ở màn cũ', async ({ page }) => {
    await openProto(page, 'S01', MISSING);
    await screenFrame(page).locator('[data-nav="S12"]').click();
    await expect(page.getByTestId('proto-toast')).toContainText('S12 chưa có');
    await expect(title(page)).toContainText('S01');
    await expect(page.locator('[data-testid="proto-screen"]')).toHaveCount(1);
    await expect(overlay(page)).toBeVisible();
  });

  test('US-50 đích thiếu: reduced-motion thì toast hiện tĩnh', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openProto(page, 'S01', MISSING);
    await screenFrame(page).locator('[data-nav="S12"]').click();
    await expect(page.getByTestId('proto-toast')).toBeVisible();
    const animations = await page.evaluate(() => document.querySelector('[data-testid="proto-toast"]')!.getAnimations({ subtree: true }).length);
    expect(animations).toBe(0);
  });
});

interface HintProbe {
  count: number;
  at200?: boolean[];
  t200?: number;
  at500?: boolean[];
  t500?: number;
}

test.describe('US-51 loé vùng bấm', () => {
  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`US-51 loé vùng bấm: bấm vùng chết, mọi [data-nav] có viền 2 px lúc 200 ms và hết lúc 500 ms (${motion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await openProto(page, 'S01');
      // Nghe click ở pha capture sau listener của runtime (cùng window): runtime đặt viền đồng bộ, test hẹn giờ đọc kiểu tính được.
      await screenFrame(page).locator('body').evaluate(() => {
        const read = () =>
          [...document.querySelectorAll('[data-nav]')].map((element) => {
            const style = getComputedStyle(element);
            return style.outlineStyle === 'solid' && Number.parseFloat(style.outlineWidth) === 2;
          });
        const probe: HintProbe = { count: document.querySelectorAll('[data-nav]').length };
        (window as unknown as { __hint: HintProbe }).__hint = probe;
        window.addEventListener(
          'click',
          () => {
            const start = performance.now();
            setTimeout(() => {
              probe.at200 = read();
              probe.t200 = performance.now() - start;
            }, 200);
            setTimeout(() => {
              probe.at500 = read();
              probe.t500 = performance.now() - start;
            }, 500);
          },
          { capture: true, once: true },
        );
      });
      const at = await deadPoint(page);
      await page.mouse.click(at.x, at.y);
      const probe = screenFrame(page).locator('body');
      await expect.poll(() => probe.evaluate(() => (window as unknown as { __hint: HintProbe }).__hint.at500 !== undefined)).toBe(true);
      const result = await probe.evaluate(() => (window as unknown as { __hint: HintProbe }).__hint);
      const detail = JSON.stringify(result);
      expect(result.count, detail).toBeGreaterThan(0);
      expect(result.t200!, detail).toBeLessThan(380);
      expect(result.at200, detail).toEqual(Array(result.count).fill(true));
      expect(result.at500, detail).toEqual(Array(result.count).fill(false));
      await expect(title(page)).toContainText('S01');
      await expect(page.locator('[data-testid="proto-screen"]')).toHaveCount(1);
    });
  }
});

test.describe('Ảnh chuẩn prototype', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`prototype-default, prototype-hints, prototype-missing-target (${scheme})`, async ({ page }) => {
      // Dùng bản chép riêng: panel phía sau lớp phủ hiện trạng thái duyệt, mà các spec khác có đổi trạng thái của hoc-lai-o-to.
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openProto(page, 'S01', MISSING);
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`prototype-default-${scheme}.png`);

      // Viền chỉ sống 400 ms, ngắn hơn thời gian chụp ổn định: ghi lại thuộc tính runtime đặt, đợi tắt rồi đặt lại y hệt để chụp.
      const at = await deadPoint(page);
      await page.mouse.click(at.x, at.y);
      const marks = await screenFrame(page).locator('body').evaluate(() => [...document.querySelectorAll('[data-nav]')].map((element) => element.getAttribute('data-studio-hint')));
      expect(marks.every((mark) => mark === 'in' || mark === 'out')).toBe(true);
      await expect(hints(page)).toHaveCount(0, { timeout: 1500 });
      await screenFrame(page).locator('body').evaluate((_, values) => {
        [...document.querySelectorAll('[data-nav]')].forEach((element, index) => element.setAttribute('data-studio-hint', values[index] as string));
      }, marks);
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`prototype-hints-${scheme}.png`);
      await screenFrame(page).locator('body').evaluate(() => document.querySelectorAll('[data-studio-hint]').forEach((element) => element.removeAttribute('data-studio-hint')));

      await screenFrame(page).locator('[data-nav="S12"]').click();
      await expect(page.getByTestId('proto-toast')).toBeVisible();
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`prototype-missing-target-${scheme}.png`);
    });
  }
});
