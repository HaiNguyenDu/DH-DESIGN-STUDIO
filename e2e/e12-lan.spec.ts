import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { pickLanAddress, readDefaultInterface } from '../apps/server/dist/lan/lan-address.js';
import { canvasUrl } from './support/canvas.js';
import { API_PORT, LAN_FRAME_PORT, LAN_PORT, WS } from './support/env.js';
import { ensureWorkspace, projectDir, request, seedSample, waitForSnapshots } from './support/studio.js';

// E12 (xem qua LAN) trên stack E2E chính: listener LAN nghe trên IP LAN thật của máy, không phải 127.0.0.1.
// IP lấy từ STUDIO_LAN_HOST, không có thì chọn như server (route mặc định, rồi en0, rồi theo tên).
const LAN_HOST = process.env['STUDIO_LAN_HOST'] || pickLanAddress(networkInterfaces(), readDefaultInterface());
const LAN_ORIGIN = `http://${LAN_HOST}:${LAN_PORT}`;
const LAN_FRAME_ORIGIN = `http://${LAN_HOST}:${LAN_FRAME_PORT}`;
/** Bản chép sample-project riêng: test điện thoại sửa file màn trong STUDIO_HOME của E2E. */
const PROJECT = 'lan-e12';
const PROJECT_NAME = 'Học lái ô tô';
const PHONE_PATH = `/m/${WS}/${PROJECT}`;

test.skip(!LAN_HOST, 'Máy không có IP LAN (IPv4 RFC 1918 ngoài VPN/bridge) và không đặt STUDIO_LAN_HOST: không có địa chỉ nào để điện thoại truy cập.');

type LanState =
  | { enabled: false; addresses?: string[] }
  | { enabled: true; project: string; host: string; url: string; qrSvg: string; expiresAt: string; addresses?: string[] };

const local = `http://127.0.0.1:${API_PORT}`;
async function lanEnable(): Promise<string> {
  const response = await fetch(`${local}/api/lan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: `${WS}/${PROJECT}` }) });
  expect(response.status).toBe(200);
  const body = (await response.json()) as LanState;
  if (!body.enabled) throw new Error('POST /api/lan không bật LAN');
  return body.url;
}
const lanDisable = async () => expect((await fetch(`${local}/api/lan`, { method: 'DELETE' })).status).toBe(200);
const lanState = async () => (await request<LanState>('GET', '/api/lan')).json;

test.beforeAll(async () => {
  test.setTimeout(240_000);
  await ensureWorkspace(WS, 'StarNest');
  await seedSample(WS, PROJECT).catch(() => undefined);
  await waitForSnapshots(WS, PROJECT);
  await waitForSnapshots(WS, PROJECT, 'dark');
});

test.beforeEach(async () => {
  await lanDisable();
});

test.afterEach(async () => {
  await lanDisable();
});

test.describe('E12 desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const shareButton = (page: Page) => page.getByRole('button', { name: 'Chia sẻ', exact: true });
  const dialog = (page: Page) => page.getByRole('dialog', { name: 'Xem qua LAN' });
  // Lúc hộp thoại mở, phần còn lại của trang bị aria-hidden nên tìm chỉ báo theo class.
  const indicator = (page: Page) => page.locator('.lan-ind');

  async function openDialog(page: Page): Promise<Locator> {
    await page.goto(canvasUrl('', WS, PROJECT));
    await expect(page.locator('.crumbs__current')).toHaveText(PROJECT_NAME);
    await expect(page.locator('.frame-slot').first()).toBeVisible();
    await shareButton(page).click();
    const d = dialog(page);
    await expect(d).toBeVisible();
    return d;
  }

  /** QR, link và đồng hồ đổi theo token và giờ chạy: che bằng mask để ảnh ổn định. */
  const masks = (page: Page) => [page.locator('.qr'), page.locator('.linkrow .field__control'), page.locator('.countdown__val'), indicator(page)];

  test('E12 bật, tắt và chỉ báo LAN trên IP LAN của máy', async ({ page }) => {
    const d = await openDialog(page);
    await expect(indicator(page)).toHaveCount(0);

    await d.getByRole('button', { name: 'Bật xem qua LAN' }).click();
    await expect(d.getByRole('button', { name: 'Tắt xem qua LAN' })).toBeVisible();
    const state = await lanState();
    if (!state.enabled) throw new Error('server chưa bật LAN');
    expect(state.url).toMatch(new RegExp(`^http://${LAN_HOST.replaceAll('.', '\\.')}:${LAN_PORT}${PHONE_PATH}\\?t=[\\w-]{43}$`));
    expect(state).toMatchObject({ project: `${WS}/${PROJECT}`, host: LAN_HOST });
    await expect(d.getByRole('img', { name: 'Mã QR mở prototype trên điện thoại' })).toHaveAttribute('data-value', state.url);
    await expect(d.getByRole('textbox', { name: 'Link' })).toHaveAttribute('data-value', state.url);
    await expect(indicator(page)).toBeVisible();

    // Link thật mở được qua IP LAN (Host đúng <ip>:<cổng>): token đổi sang cookie phiên rồi 303 về URL không còn ?t=.
    const shell = await fetch(state.url, { redirect: 'manual' });
    expect(shell.status).toBe(303);
    expect(shell.headers.get('location')).toBe(PHONE_PATH);
    expect(shell.headers.get('set-cookie')).toMatch(/^studio_lan=[\w-]+; HttpOnly; SameSite=Lax; Path=\/$/);

    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
    const pill = page.getByRole('button', { name: /^LAN · \d:\d\d$/ });
    await expect(pill).toBeVisible();
    await pill.click();
    await expect(d.getByRole('button', { name: 'Tắt xem qua LAN' })).toBeVisible();

    await d.getByRole('button', { name: 'Tắt xem qua LAN' }).click();
    await expect(d.getByRole('button', { name: 'Bật xem qua LAN' })).toBeVisible();
    await expect(indicator(page)).toHaveCount(0);
    expect(await lanState()).toMatchObject({ enabled: false });
    // Listener LAN đã đóng: IP LAN không còn nhận kết nối.
    await expect(fetch(state.url)).rejects.toThrow();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`E12 ảnh chuẩn lan-dialog-default và lan-dialog-on (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const d = await openDialog(page);
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`lan-dialog-default-${scheme}.png`, { mask: masks(page) });

      await d.getByRole('button', { name: 'Bật xem qua LAN' }).click();
      await expect(d.getByRole('img', { name: 'Mã QR mở prototype trên điện thoại' })).toBeVisible();
      await expect(indicator(page)).toBeVisible();
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`lan-dialog-on-${scheme}.png`, { mask: masks(page) });
    });
  }
});

test.describe('E12 điện thoại qua IP LAN', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'light' });

  const bar = (page: Page) => page.getByRole('toolbar', { name: 'Điều khiển prototype' });
  const code = (page: Page) => page.getByTestId('frame-code');
  const radio = (page: Page, label: 'Sáng' | 'Tối') => bar(page).getByRole('radiogroup', { name: 'Theme app' }).getByRole('radio', { name: label });
  const app = (page: Page) => page.frameLocator('iframe.phone__frame');
  const appTheme = (page: Page) => app(page).locator('html').getAttribute('data-theme');

  /** Chờ iframe hiện màn `screen` từ origin frame LAN và runtime đã chạy (data-theme có giá trị). */
  async function onScreen(page: Page, screen: string): Promise<void> {
    await expect(code(page)).toHaveText(screen);
    await expect(page.locator('iframe.phone__frame')).toHaveAttribute('src', new RegExp(`^${LAN_FRAME_ORIGIN.replaceAll('.', '\\.')}/__lan/${WS}/${PROJECT}/screens/${screen}/index\\.html$`));
    await expect(app(page).locator('[data-nav]').first()).toBeVisible();
  }

  async function openPhone(page: Page): Promise<string> {
    const url = await lanEnable();
    expect(url.startsWith(`${LAN_ORIGIN}${PHONE_PATH}?t=`)).toBe(true);
    // Kênh đẩy phải mở trước khi test tắt LAN, để không phụ thuộc thời điểm.
    const events = page.waitForEvent('websocket', (ws) => ws.url().endsWith('/api/lan/events'));
    await page.goto(url);
    expect(page.url()).toBe(`${LAN_ORIGIN}${PHONE_PATH}`);
    await onScreen(page, 'S01');
    await events;
    return url;
  }

  test('E12 mở bằng token qua IP LAN, chạm để chuyển màn, đổi theme app', async ({ page }) => {
    await openPhone(page);
    expect(new URL(page.url()).host).toBe(`${LAN_HOST}:${LAN_PORT}`);
    expect(page.viewportSize()).toEqual({ width: 390, height: 844 });
    await expect(bar(page).getByRole('button', { name: 'Lùi' })).toBeDisabled();

    await app(page).getByRole('button', { name: 'Bắt đầu' }).tap();
    await onScreen(page, 'S02');
    await expect(bar(page).getByRole('button', { name: 'Lùi' })).toBeEnabled();

    await expect.poll(() => appTheme(page)).toBe('light');
    await radio(page, 'Tối').tap();
    await expect(radio(page, 'Tối')).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => appTheme(page)).toBe('dark');

    await bar(page).getByRole('button', { name: 'Lùi' }).tap();
    await onScreen(page, 'S01');
    await expect.poll(() => appTheme(page)).toBe('dark');
  });

  test('E12 sửa file màn trong STUDIO_HOME thì thấy nội dung mới mà vẫn ở màn đang xem', async ({ page }) => {
    const file = join(projectDir(WS, PROJECT), 'screens/S02/index.html');
    const original = await readFile(file, 'utf8');
    try {
      await openPhone(page);
      await app(page).getByRole('button', { name: 'Bắt đầu' }).tap();
      await onScreen(page, 'S02');
      const heading = app(page).locator('[data-node="S02.heading"]');
      await expect(heading).toHaveText('Bạn thi hạng nào?');

      await writeFile(file, original.replace('Bạn thi hạng nào?', 'Bạn muốn thi hạng nào? (E12)'));
      await expect(heading).toHaveText('Bạn muốn thi hạng nào? (E12)', { timeout: 10_000 });
      await expect(code(page)).toHaveText('S02');
      await expect(bar(page).getByRole('button', { name: 'Lùi' })).toBeEnabled();
    } finally {
      await writeFile(file, original);
    }
  });

  test('E12 tắt LAN thì trang đang xem chuyển sang hết hạn', async ({ page }) => {
    // WS LAN báo lan.closed ngay khi tắt, không chờ lần kiểm phiên định kỳ.
    await openPhone(page);
    await lanDisable();
    await expect(page.getByRole('heading', { name: 'Link xem qua LAN đã hết hạn' })).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.locator('.codechip')).toHaveText('LAN_LINK_EXPIRED');
  });

  test('E12 trang điện thoại qua LAN có theme Studio: thanh điều khiển và nút Thử lại có màu token', async ({ page }) => {
    await lanEnable();
    await page.goto(`${LAN_ORIGIN}${PHONE_PATH}?t=sai-token-khong-hop-le`);
    const retry = page.getByRole('button', { name: 'Thử lại' });
    await expect(retry).toBeVisible();
    // Màu token chỉ có dưới :root[data-studio-theme]; thiếu thuộc tính này thì nút primary trong suốt.
    await expect(page.locator('html')).toHaveAttribute('data-studio-theme', /^(light|dark)$/);
    expect(await retry.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('gradient');
    expect(await page.locator('.codechip').evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('E12 ảnh chuẩn phone-prototype default, app-dark, expired, invalid-token', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const url = await openPhone(page);
    await expect(page).toHaveScreenshot('phone-prototype-default.png');

    await radio(page, 'Tối').tap();
    await expect.poll(() => appTheme(page)).toBe('dark');
    await expect(page).toHaveScreenshot('phone-prototype-app-dark.png');

    // Bật lại cấp token mới: link cũ hết hạn.
    await lanEnable();
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Link xem qua LAN đã hết hạn' })).toBeVisible();
    await expect(page).toHaveScreenshot('phone-prototype-expired.png');

    await page.goto(`${LAN_ORIGIN}${PHONE_PATH}?t=sai-token-khong-hop-le`);
    await expect(page.getByRole('heading', { name: 'Link không hợp lệ' })).toBeVisible();
    await expect(page).toHaveScreenshot('phone-prototype-invalid-token.png');
  });
});
