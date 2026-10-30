import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { E2E_FRAME_PORT } from './env.js';
import { HOST_PATH, lanApi, parseHms, PROJECT_NAME } from './helpers.js';

const PILL = /^LAN · \d:\d\d$/;

let api: Awaited<ReturnType<typeof lanApi>>;

test.beforeEach(async () => {
  api = await lanApi();
  await api.disable();
});

test.afterEach(async () => {
  await api.disable();
  await api.dispose();
});

const shareButton = (page: Page) => page.getByRole('button', { name: 'Chia sẻ', exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Xem qua LAN' });
const pill = (page: Page) => page.getByRole('button', { name: PILL });
// While the modal dialog is open the rest of the page is aria-hidden, so find the pill by class.
const pillBehindDialog = (page: Page) => page.locator('.lan-ind');

async function openDialog(page: Page): Promise<Locator> {
  await page.goto(HOST_PATH);
  await expect(page.locator('.crumbs__current')).toHaveText(PROJECT_NAME);
  await shareButton(page).click();
  const d = dialog(page);
  await expect(d).toBeVisible();
  return d;
}

async function enableInDialog(page: Page): Promise<Locator> {
  const d = await openDialog(page);
  await d.getByRole('button', { name: 'Bật xem qua LAN' }).click();
  await expect(d.getByRole('button', { name: 'Tắt xem qua LAN' })).toBeVisible();
  return d;
}

test.describe('AC8 hộp thoại, trạng thái chưa bật', () => {
  test('Chia sẻ mở dialog Xem qua LAN đủ nội dung, focus ở nút chính, chưa có chỉ báo LAN', async ({ page }) => {
    const d = await openDialog(page);

    await expect(d.getByRole('heading', { name: 'Xem qua LAN' })).toBeVisible();
    await expect(d).toContainText(`Mở prototype của project ${PROJECT_NAME} trên điện thoại cùng mạng Wi-Fi.`);
    const facts = d.locator('.lan-facts li');
    await expect(facts).toHaveCount(3);
    await expect(facts.nth(0)).toContainText('Wi-Fi');
    await expect(facts.nth(1)).toHaveText('Chỉ xem, không góp ý và không Inspect');
    await expect(facts.nth(2)).toHaveText('Tự tắt sau 2 giờ, hoặc bấm Tắt để dừng sớm');
    await expect(d).toContainText('Studio hiện chỉ nghe trên máy này. Bật xong mới nhận kết nối từ mạng.');

    const footer = d.locator('.dialog__footer');
    await expect(footer.getByRole('button')).toHaveText(['Đóng', 'Bật xem qua LAN']);
    await expect(d.getByRole('button', { name: 'Bật xem qua LAN' })).toBeFocused();

    await expect(pillBehindDialog(page)).toHaveCount(0);
  });
});

test.describe('AC9 hộp thoại, trạng thái đang bật', () => {
  test('QR SVG của server 176×176 đen trên trắng ở theme sáng và tối, data-value và title bằng link', async ({ page }) => {
    const d = await enableInDialog(page);
    const state = await api.get();
    if (!state.enabled) throw new Error('LAN chưa bật');

    const qr = d.getByRole('img', { name: 'Mã QR mở prototype trên điện thoại' });
    await expect(qr).toHaveAttribute('data-value', state.url);
    const box = await qr.boundingBox();
    expect(box?.width).toBe(176);
    expect(box?.height).toBe(176);

    // The QR is the server's lean-qr SVG (black modules on a white quiet zone), shown as an image.
    await expect(qr).toHaveAttribute('src', `data:image/svg+xml;charset=utf-8,${encodeURIComponent(state.qrSvg)}`);
    expect(state.qrSvg).toContain('fill="white"');
    expect(state.qrSvg).toContain('fill="black"');
    const colors = () =>
      qr.evaluate((img) => ({
        block: getComputedStyle(img.closest('.qr')!).backgroundColor,
        dialog: getComputedStyle(img.closest('.dialog')!).backgroundImage,
      }));

    const light = await colors();
    expect(light.block).toBe('rgb(255, 255, 255)');

    await page.evaluate(() => document.documentElement.setAttribute('data-studio-theme', 'dark'));
    const dark = await colors();
    // The Studio theme really changed, the QR did not.
    expect(dark.dialog).not.toBe(light.dialog);
    expect(dark.block).toBe('rgb(255, 255, 255)');

    const link = d.getByRole('textbox', { name: 'Link' });
    await expect(link).toHaveAttribute('title', state.url);
    await expect(link).toHaveAttribute('data-value', state.url);
    expect(state.url).toMatch(/^http:\/\/127\.0\.0\.1:4519\/m\/starnest\/hoc-lai-o-to\?t=[\w-]{43}$/);
    expect(state).toMatchObject({ project: 'starnest/hoc-lai-o-to', host: '127.0.0.1' });
  });

  test('Chép ghi đúng URL vào clipboard, đổi thành Đã chép khoảng 2 giây', async ({ page }) => {
    const d = await enableInDialog(page);
    const state = await api.get();
    if (!state.enabled) throw new Error('LAN chưa bật');

    const copy = d.locator('.linkrow button');
    await expect(copy).toHaveText('Chép');
    await copy.click();
    const copiedAt = Date.now();
    await expect(copy).toHaveText('Đã chép');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(state.url);
    await expect(copy).toHaveText('Chép', { timeout: 4000 });
    const shown = Date.now() - copiedAt;
    expect(shown).toBeGreaterThanOrEqual(1500);
    expect(shown).toBeLessThan(3000);
  });

  test('Tự tắt sau H:MM:SS giảm mỗi giây', async ({ page }) => {
    const d = await enableInDialog(page);
    await expect(d.locator('.countdown')).toContainText(/Tự tắt sau \d:\d\d:\d\d/);
    const value = d.locator('.countdown__val');
    const first = parseHms(await value.innerText());
    expect(first).toBeGreaterThan(2 * 3600 - 10);
    expect(first).toBeLessThanOrEqual(2 * 3600);
    await expect.poll(async () => parseHms(await value.innerText()), { timeout: 2500 }).toBeLessThan(first);
    const second = parseHms(await value.innerText());
    await expect.poll(async () => parseHms(await value.innerText()), { timeout: 2500 }).toBe(second - 1);
  });

  test('pill LAN · H:MM có tooltip, bấm pill mở lại hộp thoại ở trạng thái đang bật', async ({ page }) => {
    const d = await enableInDialog(page);
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();

    const p = pill(page);
    await expect(p).toBeVisible();
    await expect(p).toHaveText(/LAN · 1:59|LAN · 2:00/);
    const tipId = await p.getAttribute('aria-describedby');
    const tip = page.locator(`[id="${tipId}"]`);
    await expect(tip).toHaveAttribute('role', 'tooltip');
    await expect(tip).toHaveText(/^Xem qua LAN đang bật, còn \d:\d\d:\d\d$/);
    await p.hover();
    await expect(tip).toHaveCSS('opacity', '1');

    await p.click();
    await expect(d).toBeVisible();
    await expect(d.getByRole('button', { name: 'Tắt xem qua LAN' })).toBeVisible();
    await expect(d.getByRole('img', { name: 'Mã QR mở prototype trên điện thoại' })).toBeVisible();
  });
});

test.describe('AC10 tắt và đóng', () => {
  test('Tắt xem qua LAN về trạng thái chưa bật, mất chỉ báo, server enabled:false', async ({ page }) => {
    const d = await enableInDialog(page);
    await expect(pillBehindDialog(page)).toBeVisible();
    await d.getByRole('button', { name: 'Tắt xem qua LAN' }).click();
    await expect(d.getByRole('button', { name: 'Bật xem qua LAN' })).toBeVisible();
    await expect(d.getByRole('img')).toHaveCount(0);
    await expect(pillBehindDialog(page)).toHaveCount(0);
    expect(await api.get()).toMatchObject({ enabled: false });
  });

  test('Esc đóng hộp thoại và trả focus về Chia sẻ', async ({ page }) => {
    const d = await openDialog(page);
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
    await expect(shareButton(page)).toBeFocused();
  });

  test('nút Đóng đóng hộp thoại và trả focus về Chia sẻ', async ({ page }) => {
    const d = await openDialog(page);
    await d.getByRole('button', { name: 'Đóng', exact: true }).click();
    await expect(d).toBeHidden();
    await expect(shareButton(page)).toBeFocused();
  });

  for (const on of [false, true]) {
    test(`Tab và Shift+Tab giữ focus trong hộp thoại (${on ? 'đang bật' : 'chưa bật'})`, async ({ page }) => {
      const d = on ? await enableInDialog(page) : await openDialog(page);
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let i = 0; i < 8; i++) {
          await page.keyboard.press(key);
          expect(await d.evaluate((el) => el.contains(document.activeElement))).toBe(true);
        }
      }
    });
  }

  test('mở lại khi LAN đang bật (bật từ nơi khác) thì hiện trạng thái theo server', async ({ page }) => {
    await page.goto(HOST_PATH);
    await expect(shareButton(page)).toBeVisible();
    await expect(pillBehindDialog(page)).toHaveCount(0);
    const state = await api.enable();

    await shareButton(page).click();
    const d = dialog(page);
    await expect(d.getByRole('button', { name: 'Tắt xem qua LAN' })).toBeVisible();
    await expect(d.getByRole('img', { name: 'Mã QR mở prototype trên điện thoại' })).toHaveAttribute(
      'data-value',
      state.url,
    );
    await expect(pillBehindDialog(page)).toHaveAttribute('aria-label', PILL);

    // And the other way round: turned off elsewhere, reopening shows the off state.
    await page.keyboard.press('Escape');
    await api.disable();
    await shareButton(page).click();
    await expect(d.getByRole('button', { name: 'Bật xem qua LAN' })).toBeVisible();
    await expect(pillBehindDialog(page)).toHaveCount(0);
  });

  test('đếm ngược về 0 thì UI tự về trạng thái chưa bật', async ({ page }) => {
    await page.clock.install();
    const d = await enableInDialog(page);
    await expect(pillBehindDialog(page)).toBeVisible();
    await page.clock.fastForward('02:00:01');
    await page.clock.runFor(1000);
    await expect(d.getByRole('button', { name: 'Bật xem qua LAN' })).toBeVisible();
    await expect(pillBehindDialog(page)).toHaveCount(0);
  });
});

test.describe('AC8 chọn IP khi máy có nhiều IP', () => {
  test('GET trả nhiều địa chỉ thì hộp thoại cho chọn IP và POST gửi host đã chọn', async ({ page }) => {
    const real = await api.get();
    const addresses = [...(real.addresses ?? []), '10.255.255.254'];
    await page.route('**/api/lan', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), addresses } });
    });
    const posts: unknown[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/lan') posts.push(req.postDataJSON());
    });
    const d = await openDialog(page);
    const select = d.getByRole('combobox', { name: 'Địa chỉ IP của Mac' });
    await expect(select.locator('option')).toHaveText(addresses);
    await expect(select).toHaveValue(addresses[0]!);
    await select.selectOption('127.0.0.1');
    await d.getByRole('button', { name: 'Bật xem qua LAN' }).click();
    await expect(d.getByRole('button', { name: 'Tắt xem qua LAN' })).toBeVisible();
    expect(posts).toEqual([{ project: 'starnest/hoc-lai-o-to', host: '127.0.0.1' }]);
    const state = await api.get();
    expect(state).toMatchObject({ enabled: true, host: '127.0.0.1' });
  });
});

test.describe('AC11 lỗi khi bật', () => {
  const failPost = async (page: Page, status: number, body: unknown) => {
    await page.route('**/api/lan', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
        : route.continue(),
    );
  };

  test('503 LAN_NO_NETWORK ở lại trạng thái chưa bật và báo lỗi Wi-Fi', async ({ page }) => {
    await failPost(page, 503, { code: 'LAN_NO_NETWORK' });
    const d = await openDialog(page);
    await d.getByRole('button', { name: 'Bật xem qua LAN' }).click();
    const alert = d.getByRole('alert');
    await expect(alert).toHaveText('Không tìm thấy mạng Wi-Fi trên Mac. Kết nối Wi-Fi rồi bật lại.');
    await expect(d.getByRole('button', { name: 'Bật xem qua LAN' })).toBeVisible();
    await expect(d.getByRole('img')).toHaveCount(0);
    await expect(pillBehindDialog(page)).toHaveCount(0);
  });

  for (const [status, body] of [
    [500, { code: 'INTERNAL_ERROR' }],
    [404, { code: 'PROJECT_NOT_FOUND' }],
  ] as const) {
    test(`lỗi khác (${status} ${body.code}) báo lỗi chung`, async ({ page }) => {
      await failPost(page, status, body);
      const d = await openDialog(page);
      await d.getByRole('button', { name: 'Bật xem qua LAN' }).click();
      await expect(d.getByRole('alert')).toHaveText('Chưa bật được xem qua LAN. Thử lại.');
      await expect(d.getByRole('button', { name: 'Bật xem qua LAN' })).toBeVisible();
    });
  }
});

test.describe('AC18 web bundle không tải tài nguyên từ mạng', () => {
  test('mọi request của trang host đều về origin cục bộ', async ({ page, baseURL }) => {
    const urls: string[] = [];
    page.on('request', (req) => urls.push(req.url()));
    await enableInDialog(page);
    expect(urls.length).toBeGreaterThan(0);
    // The canvas loads frames from the local frame origin, which is on this machine too.
    const local = [`${baseURL}/`, `http://127.0.0.1:${E2E_FRAME_PORT}/`, 'data:'];
    const foreign = urls.filter((u) => !local.some((prefix) => u.startsWith(prefix)));
    expect(foreign).toEqual([]);
  });
});
