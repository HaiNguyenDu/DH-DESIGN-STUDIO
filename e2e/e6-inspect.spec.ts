import { expect, test, type Page } from '@playwright/test';
import { PROJECT, WS } from './support/env.js';
import { canvasCenter, frameSlot, gotoFrame, rectOf, settle, zoomPercent } from './support/canvas.js';
import { quietServer } from './support/checks.js';
import { centreOf, clickNode, cssRect, focusInFrame, hoverNode, liveFrame, nodeIn, openLive, openLiveOn, setMode } from './support/live.js';
import { ensureWorkspace, seedSample, waitForSnapshots } from './support/studio.js';

// US-20, US-21, US-22 (Inspect) và chuyển tiếp cử chỉ qua iframe (r2, docs/04 mục 3.4). Chạy ở chromium và webkit.
const FIXED_NOW = new Date('2026-10-29T12:00:00+07:00');

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await ensureWorkspace(WS, 'StarNest');
  await seedSample(WS, PROJECT).catch(() => undefined);
  await waitForSnapshots(WS, PROJECT);
  await waitForSnapshots(WS, PROJECT, 'dark');
  // Server còn kiểm nền project vừa nạp (mọi frame × 2 theme): đợi rảnh để các test nhạy thời gian (nhất là WebKit) không chạy giữa lúc đó.
  await quietServer(3000, 45_000);
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
});

const panel = (page: Page) => page.getByTestId('inspect-panel');
const hover = (page: Page) => page.getByTestId('inspect-hover');
const selection = (page: Page) => page.getByTestId('inspect-selection');
const tagOf = (page: Page, ring: ReturnType<typeof hover>) => ring.locator('.ohl__tag');
/** Giá trị có nhãn khoá (`W`, `Cỡ`) trong panel Inspect: nút bấm để chép. */
const labelled = (page: Page, key: string) => panel(page).locator('.ival', { has: page.locator('.ival__key', { hasText: new RegExp(`^${key}$`) }) });
/** Hàng `prop` theo nhãn (`Token`, `Fill`, `data-role`) và các giá trị bấm-để-chép của hàng đó. */
const prop = (page: Page, label: string) => panel(page).locator('.prop').filter({ has: page.locator('.prop__label', { hasText: new RegExp(`^${label}$`) }) });

async function inspectOn(page: Page, zoom = 1, node?: string): Promise<void> {
  if (node) await openLiveOn(page, 'S07', node, zoom);
  else await openLive(page, 'S07', zoom);
  await setMode(page, 'inspect');
}

/** Màu tính được của một token Studio (đổi qua phần tử thử để ra dạng rgb). */
const tokenColor = (page: Page, name: string) =>
  page.evaluate((variable) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${variable})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, name);

const rounded = (rect: { width: number; height: number }) => `${Math.round(rect.width)} × ${Math.round(rect.height)}`;

test.describe('US-20: chế độ Xem, Inspect, Góp ý', () => {
  test('thanh trên có nhóm Xem (V), Inspect (I), Góp ý (C); phím chuyển chế độ, kể cả khi focus ở trong iframe', async ({ page }) => {
    await openLive(page, 'S07', 1);
    const group = page.getByRole('radiogroup', { name: 'Chế độ' });
    await expect(group.getByRole('radio')).toHaveText([/Xem/, /Inspect/, /Góp ý/]);
    await expect(group.getByRole('radio', { name: /Xem/ })).toBeChecked();

    await page.keyboard.press('i');
    await expect(group.getByRole('radio', { name: /Inspect/ })).toBeChecked();
    await page.keyboard.press('c');
    await expect(group.getByRole('radio', { name: /Góp ý/ })).toBeChecked();
    await page.keyboard.press('v');
    await expect(group.getByRole('radio', { name: /Xem/ })).toBeChecked();

    // Focus trong iframe: runtime chuyển tiếp keydown về app.
    await focusInFrame(page, 'S07');
    await page.keyboard.press('i');
    await expect(group.getByRole('radio', { name: /Inspect/ })).toBeChecked();
    await page.keyboard.press('c');
    await expect(group.getByRole('radio', { name: /Góp ý/ })).toBeChecked();
    await page.keyboard.press('v');
    await expect(group.getByRole('radio', { name: /Xem/ })).toBeChecked();
  });

  test('chế độ Xem: lớp chắn phủ iframe; Inspect và Góp ý: iframe nhận con trỏ', async ({ page }) => {
    await openLive(page, 'S07', 1);
    const iframe = frameSlot(page, 'S07').locator('iframe');
    await expect(iframe).toHaveCSS('pointer-events', 'none');
    await setMode(page, 'inspect');
    await expect(iframe).toHaveCSS('pointer-events', 'auto');
    await setMode(page, 'comment');
    await expect(iframe).toHaveCSS('pointer-events', 'auto');
    await setMode(page, 'view');
    await expect(iframe).toHaveCSS('pointer-events', 'none');
  });

  test('Esc theo thứ tự: bỏ chọn phần tử, về chế độ Xem, rồi bỏ chọn frame', async ({ page }) => {
    await openLive(page, 'S07', 1, 'frame=S07');
    await setMode(page, 'inspect');
    await clickNode(page, 'S07', 'S07.optionA');
    await expect(selection(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(selection(page)).toHaveCount(0);
    await expect(page.getByRole('radio', { name: /Inspect/ })).toBeChecked();
    await expect(page.getByTestId('selection-ring')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('radio', { name: /Xem/ })).toBeChecked();
    await expect(page.getByTestId('selection-ring')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('selection-ring')).toHaveCount(0);
  });

  test('Esc khi focus ở trong iframe cũng chạy (runtime chuyển tiếp phím)', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.optionA');
    await expect(selection(page)).toBeVisible();
    await focusInFrame(page, 'S07');
    await page.keyboard.press('Escape');
    await expect(selection(page)).toHaveCount(0);
  });

  test('ở Inspect, bấm vào frame đang hiện ảnh thì camera bay vừa frame để frame thành iframe', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.2);
    await expect(frameSlot(page, 'S07').locator('img').first()).toBeVisible();
    await setMode(page, 'inspect');
    const at = centreOf(await rectOf(frameSlot(page, 'S07')));
    await page.mouse.click(at.x, at.y);
    await expect(frameSlot(page, 'S07').locator('iframe')).toBeVisible();
    await settle(page);
    expect(await zoomPercent(page)).toBeGreaterThanOrEqual(35);
  });

  test('hover: viền 1 px accent và nhãn "S07.optionA · W × H" (CSS px của frame, làm tròn)', async ({ page }) => {
    await inspectOn(page);
    await hoverNode(page, 'S07', 'S07.optionA', true);
    const expected = rounded(await cssRect(page, 'S07', 'S07.optionA'));
    await expect(tagOf(page, hover(page))).toHaveText(`S07.optionA · ${expected}`);
    await expect(hover(page)).toHaveCSS('outline-width', '1px');
    await expect(hover(page)).toHaveCSS('outline-color', await tokenColor(page, '--color-accent'));
  });
});

test.describe('US-20: viền hover và chọn theo toạ độ màn hình', () => {
  for (const zoom of [0.5, 1, 2]) {
    test(`zoom ${zoom * 100}%: viền hover vẫn 1 px, nhãn giữ cỡ chữ, viền chọn 2 px`, async ({ page }) => {
      await inspectOn(page, zoom, 'S07.optionA');
      await hoverNode(page, 'S07', 'S07.optionA', true);
      await expect(hover(page)).toBeVisible();
      await expect(hover(page)).toHaveCSS('outline-width', '1px');
      await expect(tagOf(page, hover(page))).toHaveCSS('font-size', '12px');
      // Hộp viền khớp hộp phần tử trong iframe (làm tròn về điểm ảnh màn hình).
      const box = await rectOf(nodeIn(page, 'S07', 'S07.optionA'));
      const ring = await rectOf(hover(page));
      for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(ring[key] - box[key]), key).toBeLessThanOrEqual(1);

      await clickNode(page, 'S07', 'S07.optionA', true);
      await expect(selection(page)).toHaveCSS('outline-width', '2px');
    });
  }

  test('đang pan: viền bám phần tử trong cùng rAF với camera (độ lệch tương đối ≤ 1 px ở mọi khung)', async ({ page }) => {
    await inspectOn(page, 1);
    await hoverNode(page, 'S07', 'S07.optionA', true);
    await expect(hover(page)).toBeVisible();
    const centre = await canvasCenter(page);
    await page.mouse.move(centre.x, centre.y);
    await page.evaluate(() => {
      const iframe = document.querySelector('.frame-slot[data-frame="S07"] iframe') as HTMLElement;
      const ring = document.querySelector('[data-testid="inspect-selection"], [data-testid="inspect-hover"]') as HTMLElement;
      const base = ring.getBoundingClientRect();
      const origin = iframe.getBoundingClientRect();
      const state = { worst: 0, frames: 0, running: true };
      (window as unknown as { __follow: typeof state }).__follow = state;
      const tick = () => {
        const ringBox = ring.getBoundingClientRect();
        const frameBox = iframe.getBoundingClientRect();
        const drift = Math.hypot(ringBox.x - frameBox.x - (base.x - origin.x), ringBox.y - frameBox.y - (base.y - origin.y));
        state.worst = Math.max(state.worst, drift);
        state.frames += 1;
        if (state.running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    for (let step = 0; step < 12; step += 1) await page.mouse.wheel(18, 12);
    // WebKit có lúc dồn cả loạt wheel trước khi chạy rAF: đo tiếp cho tới khi đủ khung (camera vẫn còn trôi theo loạt wheel đó).
    await page.waitForFunction(() => (window as unknown as { __follow: { frames: number } }).__follow.frames > 5);
    const result = await page.evaluate(() => {
      const state = (window as unknown as { __follow: { worst: number; frames: number; running: boolean } }).__follow;
      state.running = false;
      return state;
    });
    expect(result.frames).toBeGreaterThan(5);
    expect(result.worst).toBeLessThanOrEqual(1.01);
  });
});

test.describe('US-20: chọn phần tử bằng chuột và phím mũi tên', () => {
  test('bấm chọn S07.optionAText; ↑ chọn cha S07.optionA; ↓ chọn con đầu S07.optionAKey; không có con thì giữ nguyên', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.optionAText');
    await expect(tagOf(page, selection(page))).toContainText('S07.optionAText');
    await expect(panel(page)).toHaveAccessibleName('Inspect S07.optionAText');

    await page.keyboard.press('ArrowUp');
    await expect(tagOf(page, selection(page))).toContainText('S07.optionA ·');
    await expect(panel(page)).toHaveAccessibleName('Inspect S07.optionA');

    await page.keyboard.press('ArrowDown');
    await expect(tagOf(page, selection(page))).toContainText('S07.optionAKey');
    // S07.optionAKey không có con mang data-node: giữ nguyên.
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(200);
    await expect(panel(page)).toHaveAccessibleName('Inspect S07.optionAKey');
  });

  test('bấm phần tử không kích hoạt điều hướng của trang (data-nav): URL và frame đứng yên', async ({ page }) => {
    await inspectOn(page);
    const before = page.url();
    await clickNode(page, 'S07', 'S07.next');
    await expect(selection(page)).toBeVisible();
    expect(page.url()).toBe(before);
  });
});

test.describe('US-21: panel Inspect', () => {
  const tab = (page: Page) => page.getByRole('tab', { name: 'Inspect' });

  test('chưa chọn gì thì hiện trạng thái rỗng; tab Inspect nằm cạnh Góp ý, Kiểm và Thông tin', async ({ page }) => {
    await inspectOn(page);
    await expect(page.getByRole('tablist', { name: 'Panel phải' }).getByRole('tab')).toHaveText([/Inspect/, /Góp ý/, /Kiểm/, /Thông tin/]);
    await tab(page).click();
    await expect(page.getByText('Bấm một phần tử trong frame để xem thuộc tính')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  });

  test('đủ nhóm Bố cục, Kiểu, Chữ, Hợp đồng; giá trị khớp style tính trong DOM', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.optionAText');
    for (const title of ['Bố cục', 'Kiểu', 'Chữ', 'Tương phản', 'Hợp đồng']) await expect(panel(page).getByRole('button', { name: new RegExp(title) }).first()).toBeVisible();
    const rect = await cssRect(page, 'S07', 'S07.optionAText');
    await expect(labelled(page, 'W')).toContainText(String(Math.round(rect.width)));
    await expect(labelled(page, 'H')).toContainText(String(Math.round(rect.height)));
    const style = await nodeIn(page, 'S07', 'S07.optionAText').evaluate((element) => {
      const computed = getComputedStyle(element);
      return { size: computed.fontSize, weight: computed.fontWeight };
    });
    await expect(labelled(page, 'Cỡ')).toContainText(String(Number.parseFloat(style.size)));
    await expect(labelled(page, 'Độ đậm')).toContainText(style.weight);
    await expect(prop(page, 'data-node').locator('.ival')).toHaveText(/S07\.optionAText/);
  });

  test('S07.optionA: hợp đồng ghi data-role và data-nav', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.optionA', true);
    await expect(prop(page, 'data-role').locator('.ival')).toHaveText(/Option/);
    await expect(prop(page, 'data-nav').locator('.ival')).toHaveText(/S07/);
  });

  test('S07.next: fill là tên token đúng theo tokens.css của sample-project', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.next');
    // components.css: .c-button--primary { background-color: var(--color-accent-default) }
    await expect(prop(page, 'Token').first().locator('.ival')).toHaveText(/color-accent-default/);
    await expect(panel(page).getByText('Không phải token')).toHaveCount(0);
  });

  test('S07.timer: màu viết cứng hiện "Không phải token"', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.timer');
    await expect(panel(page).getByText('Không phải token').first()).toBeVisible();
  });

  test('đổi theme app khi đang chọn: hex, tên token và tỉ lệ tương phản cập nhật, không cần chọn lại', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.next');
    const fill = prop(page, 'Fill').locator('.ival').first();
    const ratio = labelled(page, 'Tỉ lệ');
    await expect(panel(page).getByText('Tính trên ảnh chụp theme Sáng')).toBeVisible();
    await expect(ratio).toBeVisible();
    const lightFill = await fill.innerText();
    const lightRatio = await ratio.innerText();

    await page.getByRole('radio', { name: 'Tối' }).click();
    await expect(page.frameLocator('.frame-slot[data-frame="S07"] iframe').locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(panel(page).getByText('Tính trên ảnh chụp theme Tối')).toBeVisible();
    await expect(fill).not.toHaveText(lightFill);
    await expect(prop(page, 'Token').first().locator('.ival')).toHaveText(/color-accent-default/);
    await expect(ratio).not.toHaveText(lightRatio);
    await expect(selection(page)).toBeVisible();
  });

  test('tương phản ghi đạt AA/AAA cho chữ thường và chữ lớn', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.next');
    await expect(panel(page).getByText('Chữ thường')).toBeVisible();
    await expect(panel(page).getByText('Chữ lớn')).toBeVisible();
    await expect(panel(page).getByRole('group', { name: /^AA, ngưỡng 4\.5:1/ })).toBeVisible();
    await expect(panel(page).getByRole('group', { name: /^AAA, ngưỡng 7:1/ })).toBeVisible();
    await expect(panel(page).getByRole('group', { name: /^AA, ngưỡng 3:1/ })).toBeVisible();
  });

  test('bấm một giá trị chép đúng chuỗi đó; tooltip "Bấm để chép"; phản hồi "Đã chép" trong khoảng 1,5 s', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright WebKit không cấp quyền clipboard-read; đọc clipboard chỉ kiểm ở Chromium');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.timer');
    const fill = prop(page, 'Fill').locator('.ival').first();
    const hex = (await fill.locator('.ival__text').innerText()).trim();
    expect(hex).toMatch(/^#[0-9A-F]{6}$/i);
    await fill.hover();
    await expect(page.getByRole('tooltip', { name: 'Bấm để chép' })).toBeVisible();
    await fill.click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(hex);
    await expect(fill.locator('.ival__done')).toBeVisible();
    await expect(fill.locator('.ival__done')).toHaveText('Đã chép');
    await expect(fill).toHaveClass(/is-copied/);
    await expect(fill).not.toHaveClass(/is-copied/, { timeout: 2500 });
  });
});

test.describe('US-22: đo khoảng cách bằng ⌥', () => {
  test('giữ ⌥ và hover phần tử khác: đường đo đỏ, số px khớp rect tính bằng DOM; thả ⌥ thì mất', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.optionA', true);
    const a = await cssRect(page, 'S07', 'S07.optionA');
    const b = await cssRect(page, 'S07', 'S07.optionB');
    const gap = Math.round(b.y - (a.y + a.height));
    expect(gap).toBeGreaterThan(0);

    await page.keyboard.down('Alt');
    await hoverNode(page, 'S07', 'S07.optionB', true);
    const lines = page.getByTestId('measure-line');
    await expect(lines).toHaveCount(1);
    await expect(page.getByTestId('measure-value')).toHaveText(String(gap));
    await expect(lines.first()).toHaveCSS('background-color', await tokenColor(page, '--color-error'));
    await expect(page.getByText('Đang đo · thả ⌥ để dừng')).toBeVisible();
    await page.keyboard.up('Alt');
    await expect(lines).toHaveCount(0);
  });

  for (const zoom of [0.5, 2]) {
    test(`nét đo luôn 1 px trên màn hình ở zoom ${zoom * 100}%, số px vẫn theo CSS px của frame`, async ({ page }) => {
      await inspectOn(page, zoom, 'S07.optionA');
      await clickNode(page, 'S07', 'S07.optionA', true);
      const a = await cssRect(page, 'S07', 'S07.optionA');
      const b = await cssRect(page, 'S07', 'S07.optionB');
      await page.keyboard.down('Alt');
      await hoverNode(page, 'S07', 'S07.optionB', true);
      await expect(page.getByTestId('measure-value')).toHaveText(String(Math.round(b.y - (a.y + a.height))));
      const line = await rectOf(page.getByTestId('measure-line').first());
      // Đường đo dọc: rộng 1 px. Đường đo ngang: cao 1 px.
      expect(Math.min(line.width, line.height)).toBeCloseTo(1, 1);
      await page.keyboard.up('Alt');
    });
  }

  test('hộp lồng nhau: đo tới 4 cạnh (S07.optionAText nằm trong S07.optionA)', async ({ page }) => {
    await inspectOn(page);
    await clickNode(page, 'S07', 'S07.optionA', true);
    await page.keyboard.down('Alt');
    await hoverNode(page, 'S07', 'S07.optionAText');
    await expect(page.getByTestId('measure-line')).toHaveCount(4);
    const outer = await cssRect(page, 'S07', 'S07.optionA');
    const inner = await cssRect(page, 'S07', 'S07.optionAText');
    const expected = [inner.x - outer.x, outer.x + outer.width - (inner.x + inner.width), inner.y - outer.y, outer.y + outer.height - (inner.y + inner.height)].map((n) => String(Math.round(n))).sort();
    expect((await page.getByTestId('measure-value').allInnerTexts()).sort()).toEqual(expected);
    await page.keyboard.up('Alt');
  });
});

test.describe('US-20: chuyển tiếp cử chỉ qua iframe (r2), con trỏ trên iframe ở chế độ Inspect', () => {
  test('wheel + Control zoom canvas quanh con trỏ, trang không bị zoom', async ({ page }) => {
    await inspectOn(page, 0.5);
    const frame = frameSlot(page, 'S07');
    const before = await rectOf(frame);
    const point = { x: before.x + before.width * 0.3, y: before.y + before.height * 0.4 };
    await page.mouse.move(point.x, point.y);
    const zoomBefore = await zoomPercent(page);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await settle(page);
    expect(await zoomPercent(page)).toBeGreaterThan(zoomBefore);
    const after = await rectOf(frame);
    expect((point.x - after.x) / after.width).toBeCloseTo(0.3, 1);
    expect((point.y - after.y) / after.height).toBeCloseTo(0.4, 1);
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
  });

  test('wheel thường pan canvas', async ({ page }) => {
    await inspectOn(page, 0.5);
    const frame = frameSlot(page, 'S07');
    const before = await rectOf(frame);
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.wheel(40, 90);
    await settle(page);
    const after = await rectOf(frame);
    expect(after.x - before.x).toBeCloseTo(-40, 0);
    expect(after.y - before.y).toBeCloseTo(-90, 0);
  });

  test('chụm ngón thật (CDP synthesizePinchGesture, nguồn chuột) trên iframe: visualViewport.scale giữ 1 và canvas đổi zoom', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP Input.synthesizePinchGesture chỉ có ở Chromium');
    await inspectOn(page, 0.5);
    const at = centreOf(await rectOf(frameSlot(page, 'S07')));
    const before = await zoomPercent(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizePinchGesture', { x: at.x, y: at.y, scaleFactor: 1.6, relativeSpeed: 400, gestureSourceType: 'mouse' });
    await settle(page);
    expect(await zoomPercent(page)).toBeGreaterThan(before * 1.3);
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
  });

  test('WebKit: gesturechange tổng hợp gửi trong iframe làm canvas đổi zoom', async ({ page, browserName }) => {
    test.skip(browserName !== 'webkit', 'Chỉ WebKit có GestureEvent; Chromium kiểm bằng wheel + Control và CDP pinch');
    await inspectOn(page, 0.5);
    const before = await zoomPercent(page);
    const at = centreOf(await rectOf(frameSlot(page, 'S07')));
    const prevented = await liveFrame(page, 'S07').locator('html').evaluate(
      (_html, [x, y]) => {
        const target = document.documentElement;
        const send = (type: string, scale: number) => {
          const event = new Event(type, { bubbles: true, cancelable: true }) as Event & { scale: number; clientX: number; clientY: number };
          Object.assign(event, { scale, clientX: x, clientY: y });
          target.dispatchEvent(event);
          return event.defaultPrevented;
        };
        return [send('gesturestart', 1), send('gesturechange', 1.5), send('gestureend', 1.5)];
      },
      [at.x - (await rectOf(frameSlot(page, 'S07'))).x, at.y - (await rectOf(frameSlot(page, 'S07'))).y] as const,
    );
    expect(prevented).toEqual([true, true, true]);
    await settle(page);
    expect(await zoomPercent(page)).toBeGreaterThan(before * 1.3);
  });

  test('cú chụm đang diễn ra giữ lớp chắn tới khi hết sự kiện', async ({ page }) => {
    await inspectOn(page, 0.5);
    const at = centreOf(await rectOf(frameSlot(page, 'S07')));
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -30);
    await expect(page.locator('main.canvas')).toHaveClass(/is-shielded/);
    await page.keyboard.up('Control');
    await expect(page.locator('main.canvas')).not.toHaveClass(/is-shielded/, { timeout: 1500 });
  });
});

test.describe('ảnh chuẩn Inspect (theme Studio sáng và tối)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`trạng thái inspect: empty, hover, selected, measure, not-token, app-dark, theme Studio ${scheme}`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'Ảnh chuẩn chỉ sinh cho Chromium (phông và khử răng cưa của WebKit khác)');
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: scheme });
      await inspectOn(page);
      await page.getByRole('tab', { name: 'Inspect' }).click();
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`inspect-empty-${scheme}.png`);

      await hoverNode(page, 'S07', 'S07.optionA', true);
      await expect(hover(page)).toBeVisible();
      await expect(page).toHaveScreenshot(`inspect-hover-${scheme}.png`);

      await clickNode(page, 'S07', 'S07.optionA', true);
      await expect(panel(page)).toBeVisible();
      await page.mouse.move(1000, 30);
      await expect(page).toHaveScreenshot(`inspect-selected-${scheme}.png`);

      await page.keyboard.down('Alt');
      await hoverNode(page, 'S07', 'S07.optionB', true);
      await expect(page.getByTestId('measure-line')).toHaveCount(1);
      await expect(page).toHaveScreenshot(`inspect-measure-${scheme}.png`);
      await page.keyboard.up('Alt');

      await clickNode(page, 'S07', 'S07.timer');
      await expect(panel(page).getByText('Không phải token').first()).toBeVisible();
      await page.mouse.move(1000, 30);
      await expect(page).toHaveScreenshot(`inspect-not-token-${scheme}.png`);

      await clickNode(page, 'S07', 'S07.next');
      await page.getByRole('radio', { name: 'Tối' }).click();
      await expect(panel(page).getByText('Tính trên ảnh chụp theme Tối')).toBeVisible();
      await page.mouse.move(1000, 30);
      await expect(page).toHaveScreenshot(`inspect-app-dark-${scheme}.png`);
    });
  }
});
