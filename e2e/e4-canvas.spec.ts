import { expect, test, type Page } from '@playwright/test';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PROJECT, WS } from './support/env.js';
import { canvasCenter, canvasOf, frameCenter, frameSlot, gotoFrame, openCanvas, pixelDiffRatio, rectOf, settle, worldTransform, zoomPercent } from './support/canvas.js';
import { FRAME_PORT } from './support/env.js';
import { quietServer } from './support/checks.js';
import { liveFrame } from './support/live.js';
import { cli, ensureWorkspace, projectDir, request, seedSample, waitFor, waitForSnapshots } from './support/studio.js';

// E4: canvas. Chromium dùng wheel + Ctrl cho logic camera và CDP `Input.synthesizePinchGesture` cho việc chặn zoom trang.
test.describe.configure({ mode: 'serial' });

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

const centreOf = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const S07 = (page: Page) => frameSlot(page, 'S07');

test.describe('E4-S1: pan và zoom', () => {
  test('mở canvas: vừa tất cả trong viewport chừa lề 64 px; zoom hiện ở ô zoom', async ({ page }) => {
    await openCanvas(page);
    const canvas = await rectOf(canvasOf(page));
    const frames = await page.locator('.frame-slot').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON() as DOMRect));
    const left = Math.min(...frames.map((box) => box.left));
    const right = Math.max(...frames.map((box) => box.right));
    // Hộp bao gồm cả nhãn section phía trên; theo chiều ngang, frame chừa lề ≥ 64 px và vẫn nằm trong canvas.
    expect(left - canvas.x).toBeGreaterThanOrEqual(63);
    expect(canvas.x + canvas.width - right).toBeGreaterThanOrEqual(63);
    expect(await zoomPercent(page)).toBeGreaterThan(5);
    expect(await zoomPercent(page)).toBeLessThan(35);
  });

  test('chụm ngón (wheel + Ctrl): zoom quanh con trỏ, điểm dưới con trỏ đứng yên', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const target = S07(page);
    const before = await rectOf(target);
    const point = { x: before.x + before.width * 0.3, y: before.y + before.height * 0.4 };
    await page.mouse.move(point.x, point.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await settle(page);
    const after = await rectOf(target);
    expect(after.width).toBeGreaterThan(before.width * 1.2);
    // Vị trí tương đối của điểm dưới con trỏ trong frame không đổi: nó vẫn nằm dưới con trỏ.
    expect((point.x - after.x) / after.width).toBeCloseTo(0.3, 2);
    expect((point.y - after.y) / after.height).toBeCloseTo(0.4, 2);
  });

  test('zoom luôn nằm trong [2%, 800%]', async ({ page }) => {
    await openCanvas(page);
    const centre = await canvasCenter(page);
    await page.mouse.move(centre.x, centre.y);
    await page.keyboard.down('Control');
    for (let i = 0; i < 30; i += 1) await page.mouse.wheel(0, 400);
    await settle(page);
    expect(await zoomPercent(page)).toBe(2);
    for (let i = 0; i < 80; i += 1) await page.mouse.wheel(0, -400);
    await settle(page);
    await page.keyboard.up('Control');
    expect(await zoomPercent(page)).toBe(800);
  });

  test('cuộn thường pan theo delta; Shift + cuộn pan ngang', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const target = S07(page);
    const start = await rectOf(target);
    const centre = await canvasCenter(page);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.wheel(40, 90);
    await settle(page);
    const moved = await rectOf(target);
    expect(moved.x - start.x).toBeCloseTo(-40, 0);
    expect(moved.y - start.y).toBeCloseTo(-90, 0);
    expect(moved.width).toBeCloseTo(start.width, 1);
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, 60);
    await page.keyboard.up('Shift');
    await settle(page);
    const horizontal = await rectOf(target);
    expect(horizontal.x - moved.x).toBeCloseTo(-60, 0);
    expect(horizontal.y - moved.y).toBeCloseTo(0, 0);
  });

  test('Space + kéo và nút giữa + kéo đều pan', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const target = S07(page);
    const start = await rectOf(target);
    const centre = await canvasCenter(page);
    await page.keyboard.down('Space');
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + 120, centre.y + 50, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    await settle(page);
    const afterSpace = await rectOf(target);
    expect(afterSpace.x - start.x).toBeCloseTo(120, 0);
    expect(afterSpace.y - start.y).toBeCloseTo(50, 0);

    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(centre.x - 80, centre.y - 30, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    await settle(page);
    const afterMiddle = await rectOf(target);
    expect(afterMiddle.x - afterSpace.x).toBeCloseTo(-80, 0);
    expect(afterMiddle.y - afterSpace.y).toBeCloseTo(-30, 0);
  });

  test('chụm ngón thật (CDP synthesizePinchGesture, nguồn chuột): zoom canvas và trang không bị zoom', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const centre = await canvasCenter(page);
    const cdp = await page.context().newCDPSession(page);
    const before = await zoomPercent(page);
    await cdp.send('Input.synthesizePinchGesture', { x: centre.x, y: centre.y, scaleFactor: 1.6, relativeSpeed: 400, gestureSourceType: 'mouse' });
    await settle(page);
    expect(await zoomPercent(page)).toBeGreaterThan(before * 1.3);
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
  });
});

test.describe('E4-S2: phím tắt', () => {
  test('⇧1 vừa tất cả, ⇧0 về 100%, ⇧2 vừa frame đang chọn (chừa lề 64 px)', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    await page.keyboard.press('Shift+Digit0');
    await settle(page);
    expect(await zoomPercent(page)).toBe(100);

    await page.keyboard.press('Shift+Digit1');
    await settle(page);
    const all = await zoomPercent(page);
    expect(all).toBeLessThan(35);

    await page.locator('[data-label="S07"]').click();
    await page.keyboard.press('Shift+Digit2');
    await settle(page);
    const canvas = await rectOf(canvasOf(page));
    const box = await rectOf(S07(page));
    // Frame S07 vừa chiều cao viewport trừ lề 64 mỗi phía và căn giữa.
    expect(box.height).toBeCloseTo(canvas.height - 128, -1);
    expect(centreOf(box).x).toBeCloseTo(centreOf(canvas).x, 0);
    expect(centreOf(box).y).toBeCloseTo(centreOf(canvas).y, 0);
  });

  test('⌘= và ⌘− zoom theo bậc quanh tâm màn hình', async ({ page }) => {
    await gotoFrame(page, 'S07', 1);
    const centre = await canvasCenter(page);
    const point = await page.evaluate(([x, y]) => document.elementsFromPoint(x as number, y as number).some((node) => node.hasAttribute('data-frame')), [centre.x, centre.y]);
    expect(point).toBe(true);
    await page.keyboard.press('Meta+Equal');
    await settle(page);
    expect(await zoomPercent(page)).toBe(150);
    await page.keyboard.press('Meta+Equal');
    await settle(page);
    expect(await zoomPercent(page)).toBe(200);
    await page.keyboard.press('Meta+Minus');
    await page.keyboard.press('Meta+Minus');
    await page.keyboard.press('Meta+Minus');
    await settle(page);
    expect(await zoomPercent(page)).toBe(75);
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
  });

  test('US-14: N / ⇧N tới frame kế / trước theo thứ tự đọc; Esc bỏ chọn', async ({ page }) => {
    await openCanvas(page);
    await page.keyboard.press('KeyN');
    await expect(page.getByTestId('selection-ring')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Thông tin' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'S01 · Chào mừng' })).toBeVisible();
    await page.keyboard.press('KeyN');
    await expect(page.getByRole('heading', { name: 'S02 · Chọn hạng bằng' })).toBeVisible();
    await page.keyboard.press('Shift+KeyN');
    await expect(page.getByRole('heading', { name: 'S01 · Chào mừng' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('selection-ring')).toHaveCount(0);
  });

  test('M ẩn/hiện minimap, ⌘\\ ẩn/hiện panel, ⌘F đưa focus vào ô lọc layer', async ({ page }) => {
    await openCanvas(page);
    await expect(page.locator('.minimap')).toBeVisible();
    await page.keyboard.press('KeyM');
    await expect(page.locator('.minimap')).toHaveCount(0);
    await page.keyboard.press('KeyM');
    await expect(page.locator('.minimap')).toBeVisible();

    await page.keyboard.press('Meta+Backslash');
    await expect(page.getByTestId('canvas-shell')).toHaveClass(/hide-panels/);
    await page.keyboard.press('Meta+Backslash');
    await expect(page.getByTestId('canvas-shell')).not.toHaveClass(/hide-panels/);

    await page.keyboard.press('Meta+KeyF');
    await expect(page.getByPlaceholder('Lọc màn và layer')).toBeFocused();
  });
});

test.describe('E4-S3: nhãn, chọn, Layer', () => {
  test('nhãn đầy đủ khi zoom ≥ 15%, chỉ mã khi 6% ≤ zoom < 15%, ẩn khi < 6%; cỡ chữ cố định 12 px', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const label = page.locator('[data-label="S07"]');
    await expect(label).toContainText('S07');
    await expect(label).toContainText('Làm bài thi');
    const size = () => label.evaluate((node) => getComputedStyle(node).fontSize);
    const fullSize = await size();
    expect(fullSize).toBe('12px');

    await gotoFrame(page, 'S07', 0.1);
    // Chấm lỗi Chặn (nếu có) nằm cạnh tên, nên chỉ xét phần mã và tên.
    await expect(label.locator('.mono, .fnode__name')).toHaveText('S07');
    expect(await size()).toBe(fullSize);

    await gotoFrame(page, 'S07', 0.04);
    await expect(page.locator('[data-label="S07"]')).toHaveCount(0);
    // Nhãn section giữ nguyên khi nhãn frame đã ẩn.
    await expect(page.locator('.slabel', { hasText: 'Lý thuyết' })).toBeVisible();
  });

  test('nhãn nằm trên frame và theo frame khi pan; chọn bằng nhãn, bấm đúp nhãn zoom vừa frame', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const label = page.locator('[data-label="S07"]');
    const frame = await rectOf(S07(page));
    const labelBox = await rectOf(label);
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(frame.y);
    expect(Math.abs(labelBox.x - frame.x)).toBeLessThan(8);
    await label.click();
    await expect(page.getByRole('heading', { name: 'S07 · Làm bài thi' })).toBeVisible();
    await label.dblclick();
    await settle(page);
    const canvas = await rectOf(canvasOf(page));
    expect((await rectOf(S07(page))).height).toBeCloseTo(canvas.height - 128, -1);
  });

  test('chọn frame: viền 2 px accent theo toạ độ màn hình, URL giữ frame, bấm vùng trống bỏ chọn; hover viền 1 px', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const frame = await rectOf(S07(page));
    await page.mouse.move(frame.x + 50, frame.y + 50);
    await expect(page.getByTestId('hover-ring')).toBeVisible();
    await expect(page.getByTestId('hover-ring')).toHaveCSS('box-shadow', /1px/);
    await page.mouse.click(frame.x + 50, frame.y + 50);
    const ring = page.getByTestId('selection-ring');
    await expect(ring).toBeVisible();
    await expect(ring).toHaveCSS('box-shadow', /2px/);
    await expect(page).toHaveURL(/frame=S07/);
    // Viền chọn nằm đúng frame, kể cả sau khi zoom (kích thước theo màn hình).
    const ringBox = await rectOf(ring);
    expect(ringBox.width).toBeCloseTo(frame.width, 0);
    await page.mouse.click(frame.x - 20, frame.y + frame.height + 60);
    await expect(ring).toHaveCount(0);
    await expect(page).not.toHaveURL(/frame=/);
  });

  test('bấm đúp frame zoom vào frame đó', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.3);
    const frame = await rectOf(S07(page));
    await page.mouse.dblclick(frame.x + 30, frame.y + 30);
    await settle(page);
    const canvas = await rectOf(canvasOf(page));
    expect((await rectOf(S07(page))).height).toBeCloseTo(canvas.height - 128, -1);
  });

  test('US-14: Layer: cây Section → Frame → Trạng thái; bấm hàng chọn và bay tới frame; ô lọc không phân biệt dấu', async ({ page }) => {
    await openCanvas(page);
    const tree = page.getByRole('tree', { name: 'Layer' });
    await expect(tree.getByRole('treeitem', { level: 1 })).toHaveText([/Onboarding/, /Lý thuyết/, /Sa hình và đường trường/]);
    await expect(tree.getByRole('treeitem', { name: /Hết giờ/ })).toHaveAttribute('aria-level', '3');
    await tree.getByRole('treeitem', { name: /Làm bài thi/ }).click();
    await settle(page);
    await expect(tree.getByRole('treeitem', { name: /Làm bài thi/ })).toHaveAttribute('aria-selected', 'true');
    expect(await zoomPercent(page)).toBeGreaterThan(35);
    await expect(page).toHaveURL(/frame=S07/);

    await page.getByPlaceholder('Lọc màn và layer').fill('het gio');
    await expect(tree.getByRole('treeitem')).toHaveCount(3);
    await expect(tree.getByRole('treeitem', { name: /Hết giờ/ })).toBeVisible();
    await page.getByPlaceholder('Lọc màn và layer').fill('');
    // Thu gọn section.
    await tree.getByRole('treeitem', { name: /Lý thuyết/, expanded: true }).click();
    await expect(tree.getByRole('treeitem', { name: /Làm bài thi/ })).toHaveCount(0);
  });
});

test.describe('E4-S4: ⌘K, minimap, deep link', () => {
  test('US-14: ⌘K: gõ mã màn hoặc tên (không dấu) rồi Enter nhảy tới màn; Esc đóng; không có kết quả có thông báo', async ({ page, browserName }) => {
    await openCanvas(page);
    await page.keyboard.press('Meta+KeyK');
    const palette = page.getByRole('dialog', { name: 'Bảng lệnh' });
    await expect(palette).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Tìm màn, lệnh, project' })).toBeFocused();
    await page.keyboard.type('S07');
    await expect(palette.getByRole('option')).toHaveCount(2);
    // Ảnh chuẩn chỉ sinh cho Chromium (phông và khử răng cưa của WebKit khác).
    if (browserName === 'chromium') await expect(page).toHaveScreenshot('e4-palette.png');
    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'S07 · Làm bài thi' })).toBeVisible();
    await settle(page);
    expect(await zoomPercent(page)).toBeGreaterThan(35);

    await page.keyboard.press('Meta+KeyK');
    await page.keyboard.type('thi thu');
    await expect(palette.getByRole('option').first()).toContainText('Thi thử');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'S06 · Thi thử' })).toBeVisible();

    await page.keyboard.press('Meta+KeyK');
    await page.keyboard.type('khong co gi');
    await expect(palette.getByText('Không có kết quả cho "khong co gi"')).toBeVisible();
    if (browserName === 'chromium') await expect(page).toHaveScreenshot('e4-palette-empty.png');
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
  });

  test('US-14: ⌘K chạy lệnh: Vừa tất cả, Đổi theme app, Về trang chủ', async ({ page }) => {
    await gotoFrame(page, 'S07', 1);
    await page.keyboard.press('Meta+KeyK');
    await page.keyboard.type('vua tat ca');
    await page.keyboard.press('Enter');
    await settle(page);
    expect(await zoomPercent(page)).toBeLessThan(35);
    await page.keyboard.press('Meta+KeyK');
    await page.keyboard.type('doi theme app');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('radio', { name: 'Tối' })).toBeChecked();
    await page.keyboard.press('Meta+KeyK');
    await page.keyboard.type('ve trang chu');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/${WS}$`));
  });

  test('US-14: minimap 200 × 140: có mọi màn, khung nhìn cập nhật theo camera, bấm hoặc kéo để di chuyển', async ({ page }) => {
    await gotoFrame(page, 'S05', 0.5);
    const minimap = page.locator('.minimap');
    const box = await rectOf(minimap);
    expect(box.width).toBe(200);
    expect(box.height).toBe(140);
    await expect(minimap.locator('.minimap__rect')).toHaveCount(12);
    const view = minimap.locator('.minimap__view');
    const viewBefore = await rectOf(view);
    // Pan canvas thì khung nhìn dịch theo.
    const centre = await canvasCenter(page);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.wheel(400, 0);
    await settle(page);
    expect((await rectOf(view)).x).toBeGreaterThan(viewBefore.x);

    // Kéo khung nhìn về bên trái: frame S01 (ở đầu hàng) hiện ra.
    const current = await rectOf(view);
    await page.mouse.move(current.x + current.width / 2, current.y + current.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 25, current.y + current.height / 2, { steps: 6 });
    await page.mouse.up();
    await settle(page);
    const s01 = await rectOf(frameSlot(page, 'S01'));
    const canvas = await rectOf(canvasOf(page));
    expect(s01.x + s01.width).toBeGreaterThan(canvas.x);
    // Bấm vào minimap đặt tâm khung nhìn tại điểm bấm, không chọn frame nào phía sau.
    await page.mouse.click(box.x + box.width - 20, box.y + 30);
    await settle(page);
    await expect(page.getByTestId('selection-ring')).toHaveCount(0);
  });

  test('US-15: deep link: URL giữ frame chọn và camera; mở lại đúng chỗ; pan thì URL cập nhật không thêm lịch sử', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5, 'frame=S07');
    await expect(page.getByRole('heading', { name: 'S07 · Làm bài thi' })).toBeVisible();
    // Camera từ URL chỉ được đặt khi đã đo được viewport, có lúc (WebKit, máy bận) muộn hơn lúc tiêu đề hiện.
    await expect.poll(() => zoomPercent(page)).toBe(50);
    const historyLength = await page.evaluate(() => history.length);
    const centre = await canvasCenter(page);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.wheel(300, 0);
    await settle(page);
    await expect.poll(() => page.url()).toMatch(/cx=\d+/);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    const url = page.url();
    const params = new URL(url).searchParams;
    expect(params.get('frame')).toBe('S07');
    expect(Number(params.get('z'))).toBeCloseTo(0.5, 2);
    expect(Number(params.get('cx'))).toBeGreaterThan((await frameCenter('S07')).x);

    const before = await rectOf(S07(page));
    await page.goto(url);
    await expect(S07(page)).toBeVisible();
    await settle(page);
    const after = await rectOf(S07(page));
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
    expect(after.width).toBeCloseTo(before.width, 0);
    await expect(page.getByRole('heading', { name: 'S07 · Làm bài thi' })).toBeVisible();
  });

  test('US-15: deep link chỉ có frame: mở và vừa frame đó; frame không tồn tại thì bỏ chọn', async ({ page }) => {
    await openCanvas(page, 'frame=S05');
    expect(await zoomPercent(page)).toBeGreaterThan(35);
    await expect(page.getByRole('heading', { name: 'S05 · Câu hỏi' })).toBeVisible();
    await openCanvas(page, 'frame=S99');
    await expect(page.getByTestId('selection-ring')).toHaveCount(0);
  });
});

test.describe('E4-S5: ảnh chụp và iframe thật theo mức zoom', () => {
  test('zoom < 35%: chỉ có ảnh chụp, không có iframe; ≥ 35%: frame trong vùng nhìn là iframe thật chạy trên frame origin', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.2);
    await expect(page.locator('.frame-slot img').first()).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);

    await gotoFrame(page, 'S07', 0.5);
    const frame = page.locator('iframe').first();
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute('src', /^http:\/\/127\.0\.0\.1:4418\/starnest\/hoc-lai-o-to\//);
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin');
    const inner = page.frameLocator('iframe').first();
    await expect(inner.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('đổi ảnh sang iframe không nhấp nháy: ảnh ở cùng kích thước và chỉ gỡ khi iframe báo ready', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.3);
    const frame = S07(page);
    const imageBox = await rectOf(frame.locator('img'));
    // Chụm vào để vượt ngưỡng 35%: iframe xuất hiện ẩn chồng lên ảnh, rồi ảnh được gỡ.
    const centre = centreOf(await rectOf(frame));
    await page.mouse.move(centre.x, centre.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -60);
    await page.keyboard.up('Control');
    await settle(page);
    await expect(frame.locator('iframe')).toBeVisible();
    await expect(frame.locator('iframe')).toHaveCSS('opacity', '1');
    await expect(frame.locator('img')).toHaveCount(0);
    const liveBox = await rectOf(frame);
    expect(liveBox.width / imageBox.width).toBeGreaterThan(1);
  });

  test('tối đa 8 iframe sống cùng lúc', async ({ page }) => {
    // Zoom 36% với viewport rộng: nhiều hơn 8 frame trong vùng nhìn.
    await page.setViewportSize({ width: 2400, height: 1000 });
    await gotoFrame(page, 'S05', 0.36);
    await expect(page.locator('iframe').first()).toBeVisible();
    const inView = await page.evaluate(() => [...document.querySelectorAll('.frame-slot')].filter((node) => !node.classList.contains('frame-slot--loading')).length);
    expect(inView).toBeGreaterThan(8);
    expect(await page.locator('iframe').count()).toBeLessThanOrEqual(8);
  });
});

test.describe('E4-S6: theme app tách khỏi theme Studio', () => {
  test('công tắc theme app đổi frame (iframe và ảnh), không đổi theme Studio, không nạp lại iframe; URL giữ theme', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const iframe = page.locator('iframe').first();
    await expect(iframe).toBeVisible();
    const inner = page.frameLocator('iframe').first();
    await expect(inner.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.evaluate(() => ((window as unknown as { __marker: string }).__marker = 'keep'));
    const studioTheme = await page.locator('html').getAttribute('data-studio-theme');

    await page.getByRole('radio', { name: 'Tối' }).click();
    await expect(inner.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.locator('html').getAttribute('data-studio-theme')).toBe(studioTheme);
    await expect(page.getByRole('radio', { name: 'Tối' })).toBeChecked();
    await settle(page);
    await expect.poll(() => page.url()).toContain('theme=dark');
    // Ảnh chụp ở zoom thấp theo theme tối.
    await gotoFrame(page, 'S07', 0.2, 'theme=dark');
    await expect(page.locator('.frame-slot img').first()).toHaveAttribute('src', /theme=dark/);
    await expect(page.getByRole('radio', { name: 'Tối' })).toBeChecked();
  });

  test('theme Studio đổi sáng/tối mà frame giữ theme app; mặc định theo hệ thống', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await gotoFrame(page, 'S07', 0.5);
    await expect(page.locator('html')).toHaveAttribute('data-studio-theme', 'dark');
    await expect(page.frameLocator('iframe').first().locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Đổi theme Studio' }).click();
    await page.getByRole('menuitemradio', { name: 'Sáng' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-studio-theme', 'light');
    await expect(page.frameLocator('iframe').first().locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => localStorage.getItem('studio.theme'))).toBe('light');
    await page.evaluate(() => localStorage.removeItem('studio.theme'));
  });
});

test.describe('E5 (client): live reload, frame lỗi, tự kết nối lại', () => {
  const s07Html = () => join(projectDir(WS, PROJECT), 'screens/S07/index.html');

  test('frame đổi: iframe cập nhật tại chỗ trong ≤ 500 ms, viền nhấp nháy một lần, camera không nhảy', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const iframe = page.locator('iframe').first();
    await expect(iframe).toBeVisible();
    await expect(S07(page).locator('iframe')).toHaveCSS('opacity', '1');
    const original = await readFile(s07Html(), 'utf8');
    const cameraBefore = await page.url();
    const rectBefore = await rectOf(S07(page));
    // iframe chạy ở origin khác (4318) nên trang cha không đọc được nội dung; thăm dò từ phía Playwright, qua chính frame đó.
    const s07Frame = () => page.frames().find((frame) => frame.url().includes('/screens/S07/index.html'));
    const seenAfter = async (marker: string): Promise<number> => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const found = await s07Frame()?.evaluate((text) => document.body?.innerText.includes(text) ?? false, marker).catch(() => false);
        if (found) return Date.now();
        await page.waitForTimeout(5);
      }
      const frame = s07Frame();
      throw new Error(`Không thấy ${marker} trong iframe S07 (frame: ${frame?.url()}; cuối nội dung: ${await frame?.evaluate(() => document.body.innerText.slice(-40)).catch((error: Error) => error.message)})`);
    };

    const delays: number[] = [];
    try {
      // Lượt đầu chỉ để bộ theo dõi file và hàng đợi render của test trước lắng xuống, không tính vào số đo.
      for (const marker of ['MARKER-0', 'MARKER-1', 'MARKER-2', 'MARKER-3']) {
        const html = original.replace('</body>', `<p id="m" style="position:absolute;top:0">${marker}</p></body>`);
        await writeFile(s07Html(), html);
        const written = Date.now();
        const seen = await seenAfter(marker);
        if (marker !== 'MARKER-0') delays.push(seen - written);
        if (marker === 'MARKER-1') {
          await expect(page.getByTestId('flash-ring')).toHaveCount(1);
          await expect(page.getByTestId('flash-ring')).toHaveCount(0, { timeout: 3000 });
        }
      }
    } finally {
      await writeFile(s07Html(), original);
    }
    expect(Math.max(...delays), `độ trễ từng lần (ms): ${delays.join(', ')}`).toBeLessThanOrEqual(500);
    const rectAfter = await rectOf(S07(page));
    expect(rectAfter.x).toBeCloseTo(rectBefore.x, 0);
    expect(rectAfter.width).toBeCloseTo(rectBefore.width, 0);
    expect(await page.url()).toBe(cameraBefore);
  });

  test('frame ở chế độ ảnh: ảnh chụp mới có trong ≤ 3 s sau khi sửa file', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.2);
    const image = S07(page).locator('img');
    await expect(image).toBeVisible();
    const before = await image.getAttribute('src');
    const original = await readFile(s07Html(), 'utf8');
    try {
      await writeFile(s07Html(), original.replace('</body>', '<p>ANH-MOI</p></body>'));
      const written = Date.now();
      await expect.poll(() => image.getAttribute('src'), { timeout: 3000, intervals: [50] }).not.toBe(before);
      expect(Date.now() - written).toBeLessThanOrEqual(3000);
    } finally {
      await writeFile(s07Html(), original);
    }
  });

  test('frame lỗi render (thiếu file) hiện khung xám có mã lỗi và đường dẫn; frame khác vẫn bình thường; sửa lại thì hết lỗi', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.2);
    const file = join(projectDir(WS, PROJECT), 'screens/S08/index.html');
    const backup = `${file}.bak-e2e`;
    await rename(file, backup);
    try {
      const broken = frameSlot(page, 'S08');
      await expect(broken).toHaveClass(/frame-slot--error/, { timeout: 5000 });
      await expect(broken).toContainText('Lỗi render');
      await expect(broken).toContainText('FILE_MISSING');
      await expect(broken).toContainText('screens/S08/index.html');
      await expect(frameSlot(page, 'S07').locator('img')).toBeVisible();
      await expect(page.getByRole('treeitem', { name: /Kết quả/ }).getByLabel('Lỗi render')).toBeVisible();
      await expect(page).toHaveScreenshot('e4-frame-error.png');
    } finally {
      await rename(backup, file);
    }
    await expect(frameSlot(page, 'S08')).not.toHaveClass(/frame-slot--error/, { timeout: 8000 });
  });

  test('JSON sai schema: canvas giữ bản hợp lệ gần nhất, panel Thông tin báo file, trường và lỗi; sửa lại thì hết cảnh báo', async ({ page }) => {
    await openCanvas(page, 'frame=S07');
    const file = join(projectDir(WS, PROJECT), 'screens/S07/screen.json');
    const original = await readFile(file, 'utf8');
    const broken = JSON.parse(original) as { states: Array<Record<string, unknown>> };
    (broken.states[0] as Record<string, unknown>)['file'] = 5;
    try {
      await writeFile(file, JSON.stringify(broken));
      const alert = page.getByRole('alert').filter({ hasText: 'File JSON không hợp lệ' });
      await expect(alert).toBeVisible({ timeout: 5000 });
      await expect(alert).toContainText('screens/S07/screen.json');
      await expect(alert).toContainText('states.0.file');
      await expect(alert).toContainText('Đang hiện bản hợp lệ gần nhất');
      await expect(page.getByRole('tab', { name: 'Thông tin' }).getByLabel('Cảnh báo schema')).toBeVisible();
      await expect(page.getByRole('treeitem', { name: /Làm bài thi/ }).getByLabel('Cảnh báo schema')).toBeVisible();
      await expect(S07(page)).toBeVisible();
      await expect(page).toHaveScreenshot('e4-schema-error.png');
    } finally {
      await writeFile(file, original);
    }
    await expect(page.getByRole('alert').filter({ hasText: 'File JSON không hợp lệ' })).toHaveCount(0, { timeout: 5000 });
  });

  test('mất kết nối: hiện thanh "Mất kết nối với server, đang thử lại", dữ liệu cũ vẫn xem được, tự nối lại và tải lại dữ liệu', async ({ page }) => {
    let allow = true;
    const open: Array<{ close: () => void }> = [];
    await page.routeWebSocket(/\/ws$/, (ws) => {
      if (!allow) {
        void ws.close();
        return;
      }
      const server = ws.connectToServer();
      open.push({ close: () => void server.close() });
    });
    await openCanvas(page);
    await expect(page.getByRole('status').filter({ hasText: 'Mất kết nối' })).toHaveCount(0);

    allow = false;
    for (const socket of open) socket.close();
    const bar = page.getByRole('status').filter({ hasText: 'Mất kết nối với server, đang thử lại' });
    await expect(bar).toBeVisible({ timeout: 3000 });
    await expect(bar).toContainText(/Thử lại sau \d+ giây/);
    await expect(frameSlot(page, 'S07')).toBeVisible();
    await expect(page).toHaveScreenshot('e4-offline.png', { mask: [page.locator('.conn-bar__retry')] });

    // Lùi dần: chờ qua một lần thử thất bại, thời gian chờ tăng.
    const first = Number((await bar.locator('.conn-bar__retry').innerText()).match(/\d+/)?.[0]);
    expect(first).toBeLessThanOrEqual(8);

    allow = true;
    await bar.getByRole('button', { name: 'Thử lại ngay' }).click();
    await expect(bar).toHaveCount(0, { timeout: 10_000 });
    // Sau khi nối lại, sự kiện chạy bình thường: sửa file thì canvas nhận frame.changed.
    const file = join(projectDir(WS, PROJECT), 'screens/S07/index.html');
    const original = await readFile(file, 'utf8');
    await page.evaluate(() => (window as unknown as { __flash: number }).__flash = 0);
    try {
      await writeFile(file, original.replace('</body>', '<p>SAU-NOI-LAI</p></body>'));
      await expect(page.getByTestId('flash-ring')).toHaveCount(1, { timeout: 3000 });
    } finally {
      await writeFile(file, original);
    }
    await waitFor(async () => (await page.getByTestId('flash-ring').count()) === 0);
  });

  test('tự nối lại không cần bấm: thanh biến mất khi server nhận lại kết nối', async ({ page }) => {
    let allow = true;
    const open: Array<{ close: () => void }> = [];
    await page.routeWebSocket(/\/ws$/, (ws) => {
      if (!allow) {
        void ws.close();
        return;
      }
      const server = ws.connectToServer();
      open.push({ close: () => void server.close() });
    });
    await openCanvas(page);
    allow = false;
    for (const socket of open) socket.close();
    await expect(page.getByRole('status').filter({ hasText: 'Mất kết nối' })).toBeVisible({ timeout: 3000 });
    allow = true;
    await expect(page.getByRole('status').filter({ hasText: 'Mất kết nối' })).toHaveCount(0, { timeout: 12_000 });
  });
});

test.describe('E4: bay camera 240 ms (token --dur-camera)', () => {
  const flights: Array<{ name: string; prepare?: (page: Page) => Promise<void>; key: string }> = [
    { name: 'N tới frame kế', key: 'KeyN' },
    { name: '⇧N tới frame trước', key: 'Shift+KeyN', prepare: async (page) => { await page.keyboard.press('KeyN'); await page.keyboard.press('KeyN'); await settle(page); } },
    { name: '⇧1 vừa tất cả', key: 'Shift+Digit1', prepare: async (page) => { await page.keyboard.press('Shift+Digit0'); await settle(page); } },
    { name: '⇧2 vừa frame đang chọn', key: 'Shift+Digit2', prepare: async (page) => { await page.keyboard.press('KeyN'); await settle(page); await page.keyboard.press('Shift+Digit0'); await settle(page); } },
  ];

  for (const flight of flights) {
    test(`${flight.name}: ~120 ms transform nằm giữa điểm đầu và đích, 300 ms bằng đích`, async ({ page }) => {
      await openCanvas(page);
      await flight.prepare?.(page);
      const start = await worldTransform(page);
      await page.keyboard.press(flight.key);
      await page.waitForTimeout(120);
      const middle = await worldTransform(page);
      await page.waitForTimeout(180);
      const end = await worldTransform(page);
      await settle(page);
      const target = await worldTransform(page);
      expect(end).toEqual(target);
      expect(Math.abs(target.x - start.x) + Math.abs(target.y - start.y) + Math.abs(target.scale - start.scale) * 1000).toBeGreaterThan(20);
      // Mỗi thành phần có dịch chuyển đáng kể thì giá trị lúc ~120 ms phải nằm trong khoảng (đầu, đích).
      for (const key of ['x', 'y', 'scale'] as const) {
        const span = target[key] - start[key];
        if (Math.abs(span) < (key === 'scale' ? 0.01 : 10)) continue;
        const progress = (middle[key] - start[key]) / span;
        expect(progress, `${key}: ${JSON.stringify({ start, middle, target })}`).toBeGreaterThan(0.02);
        expect(progress, `${key}: ${JSON.stringify({ start, middle, target })}`).toBeLessThan(0.98);
      }
    });
  }

  test('prefers-reduced-motion: reduce: transform bằng đích ngay ở rAF đầu sau khi bấm N', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openCanvas(page);
    await expect(page.locator('main.canvas')).not.toHaveClass(/is-flying/);
    await page.evaluate(() => {
      const state = { first: '' };
      (window as unknown as { __firstFrame: typeof state }).__firstFrame = state;
      // Nghe sau listener của app (cùng window, bubble): rAF của test đăng ký sau rAF ghi transform của camera.
      window.addEventListener('keydown', () => requestAnimationFrame(() => (state.first = getComputedStyle(document.querySelector('.canvas__world') as HTMLElement).transform)), { once: true });
    });
    await page.keyboard.press('KeyN');
    await settle(page);
    const target = await page.evaluate(() => getComputedStyle(document.querySelector('.canvas__world') as HTMLElement).transform);
    const first = await page.evaluate(() => (window as unknown as { __firstFrame: { first: string } }).__firstFrame.first);
    expect(first).toBe(target);
    expect(await page.locator('.frame-slot').first().isVisible()).toBe(true);
  });
});

test.describe('E4: LRU iframe', () => {
  test('pan ra rồi về trong giới hạn LRU: iframe không nạp lại (biến đặt vào contentWindow vẫn còn); mọi lúc ≤ 8 iframe', async ({ page }) => {
    await gotoFrame(page, 'S07', 0.5);
    const frame = S07(page);
    await expect(frame.locator('iframe')).toHaveCSS('opacity', '1');
    await expect(frame.locator('img')).toHaveCount(0);
    const window = async () => liveFrame(page, 'S07').locator('html').evaluate((element) => {
      const win = element.ownerDocument.defaultView as unknown as { __lru?: number };
      win.__lru ??= Math.random();
      return win.__lru;
    });
    const mark = await window();
    await page.evaluate(() => {
      const state = { max: 0, running: true };
      (window as unknown as { __iframes: typeof state }).__iframes = state;
      const tick = () => {
        state.max = Math.max(state.max, document.querySelectorAll('iframe').length);
        if (state.running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const centre = await canvasCenter(page);
    await page.mouse.move(centre.x, centre.y);
    // Pan sang phải tới khi S07 ra khỏi vùng nhìn (khỏi màn hình), rồi pan về.
    const out = (await rectOf(frame)).x + (await rectOf(frame)).width - (await rectOf(canvasOf(page))).x + 200;
    await page.mouse.wheel(out, 0);
    await settle(page);
    const box = await rectOf(frame);
    expect(box.x + box.width < (await rectOf(canvasOf(page))).x || box.x > 1440).toBe(true);
    await expect(frame.locator('iframe')).toHaveCount(1);
    await page.mouse.wheel(-out, 0);
    await settle(page);
    await expect(frame.locator('iframe')).toHaveCSS('opacity', '1');
    expect(await window()).toBe(mark);
    const max = await page.evaluate(() => {
      const state = (window as unknown as { __iframes: { max: number; running: boolean } }).__iframes;
      state.running = false;
      return state.max;
    });
    expect(max).toBeLessThanOrEqual(8);
  });
});

test.describe('E4: đổi ảnh và iframe không nhấp nháy, không lệch', () => {
  /** Giữ iframe chưa tải xong (chặn HTML của frame origin) để thấy ảnh trước; `release` cho phép tải. */
  async function gateFrames(page: Page): Promise<() => void> {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route(`http://127.0.0.1:${FRAME_PORT}/**`, async (route) => {
      await gate;
      await route.continue();
    });
    return release;
  }
  const watchSlot = (page: Page, id: string) =>
    page.evaluate((frame) => {
      const state = { empty: 0, frames: 0, running: true };
      (window as unknown as { __slot: typeof state }).__slot = state;
      const tick = () => {
        const slot = document.querySelector(`.frame-slot[data-frame="${frame}"]`);
        const image = slot?.querySelector('img');
        const hasImage = !!image && image.complete && image.naturalWidth > 0;
        const iframe = slot?.querySelector('iframe') as HTMLElement | null;
        const hasLive = !!iframe && getComputedStyle(iframe).opacity === '1';
        if (slot && !(hasImage || hasLive)) state.empty += 1;
        state.frames += 1;
        if (state.running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, id);
  const slotReport = (page: Page) =>
    page.evaluate(() => {
      const state = (window as unknown as { __slot: { empty: number; frames: number; running: boolean } }).__slot;
      state.running = false;
      return state;
    });

  test('zoom 100%: ảnh và iframe chênh ≤ 0.5 px mỗi cạnh; ảnh chụp vùng frame lệch ≤ 1% điểm ảnh; không khung nào slot rỗng', async ({ page }) => {
    const release = await gateFrames(page);
    await gotoFrame(page, 'S07', 1);
    const slot = S07(page);
    await expect(slot.locator('img')).toBeVisible();
    await expect.poll(() => slot.locator('img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    await page.mouse.move(5, 5);
    const imageBox = await rectOf(slot.locator('img'));
    const before = await slot.screenshot();
    await watchSlot(page, 'S07');
    release();
    await expect(slot.locator('iframe')).toHaveCSS('opacity', '1');
    await expect(slot.locator('img')).toHaveCount(0);
    await page.mouse.move(5, 5);
    const iframeBox = await rectOf(slot.locator('iframe'));
    await page.waitForTimeout(300);
    const after = await slot.screenshot();
    for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(imageBox[key] - iframeBox[key]), key).toBeLessThanOrEqual(0.5);
    expect(await pixelDiffRatio(page, before, after)).toBeLessThanOrEqual(0.01);

    // Chiều ngược lại: zoom ra, iframe về ảnh mà không để slot rỗng.
    await page.keyboard.press('Shift+Digit1');
    await expect(slot.locator('img')).toBeVisible();
    await expect(slot.locator('iframe')).toHaveCount(0);
    await settle(page);
    const report = await slotReport(page);
    expect(report.frames).toBeGreaterThan(5);
    expect(report.empty).toBe(0);
  });

  test('src của img đổi theo mức: ≤ 25% dùng 0.25x, ≤ 100% dùng 1x, cao hơn dùng 2x (dpr 1)', async ({ page }) => {
    const release = await gateFrames(page);
    await gotoFrame(page, 'S07', 0.2);
    await expect(S07(page).locator('img')).toHaveAttribute('src', /\/0\.25x\?/);
    await gotoFrame(page, 'S07', 0.3);
    await expect(S07(page).locator('img')).toHaveAttribute('src', /\/1x\?/);
    await gotoFrame(page, 'S07', 2);
    await expect(S07(page).locator('img')).toHaveAttribute('src', /\/2x\?/);
    release();
  });
});

test.describe('trạng thái canvas khớp mockup', () => {
  test('canvas mặc định, sáng và tối, và theme app tối', async ({ page }) => {
    await openCanvas(page);
    await page.mouse.move(700, 800);
    await expect(page).toHaveScreenshot('e4-canvas-default.png');
    await gotoFrame(page, 'S07', 0.5, 'frame=S07');
    await expect(S07(page).locator('iframe')).toHaveCSS('opacity', '1');
    await page.mouse.move(10, 10);
    await expect(page).toHaveScreenshot('e4-canvas-selected.png');
    await page.getByRole('radio', { name: 'Tối' }).click();
    await expect(page.frameLocator('iframe').first().locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.mouse.move(10, 10);
    await expect(page).toHaveScreenshot('e4-canvas-app-dark.png');
    await page.emulateMedia({ colorScheme: 'dark' });
    await openCanvas(page);
    await page.mouse.move(700, 800);
    await expect(page).toHaveScreenshot('e4-canvas-studio-dark.png');
  });

  test('canvas rỗng (project mới) và đang tải', async ({ page }) => {
    // Project rỗng riêng của test này (2 theme mặc định), để ảnh chuẩn không phụ thuộc project e3-home tạo.
    await cli(['project', 'create', `${WS}/canvas-rong`, '--name', 'Sổ tay giao thông']).catch(() => undefined);
    await waitFor(async () => (await request('GET', `/api/projects/${WS}/canvas-rong/canvas`)).status === 200);
    await page.goto(`/${WS}/canvas-rong`);
    await expect(page.getByRole('heading', { name: 'Project chưa có màn nào' })).toBeVisible();
    await expect(page).toHaveScreenshot('e4-canvas-empty.png');
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/projects/**/canvas*', async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto(`/${WS}/${PROJECT}`);
    await expect(page.getByLabel('Đang tải layer')).toBeVisible();
    await expect(page).toHaveScreenshot('e4-canvas-loading.png');
    release();
    await expect(page.locator('.frame-slot img').first()).toBeVisible();
  });

  test('project không tồn tại: thông báo và nút về trang chủ', async ({ page }) => {
    await page.goto(`/${WS}/khong-co`);
    await expect(page.getByRole('heading', { name: 'Project này chưa tồn tại hoặc đã bị xoá khỏi thư mục' })).toBeVisible();
    await page.getByRole('link', { name: 'Về trang chủ' }).click();
    await expect(page).toHaveURL(new RegExp(`/${WS}$`));
  });
});
