import { expect, test } from '@playwright/test';
import type { Frame, Page } from '@playwright/test';
import { E2E_LAN_FRAME_ORIGIN, E2E_LAN_ORIGIN } from './env.js';
import { lanApi, PHONE_PATH } from './helpers.js';

const VIEWPORT = { width: 412, height: 915 };
const BAR = 56;
const SAFE = 24;

let api: Awaited<ReturnType<typeof lanApi>>;

test.beforeEach(async () => {
  api = await lanApi();
  await api.disable();
});

test.afterEach(async () => {
  await api.disable();
  await api.dispose();
});

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Điều khiển prototype' });
const backBtn = (page: Page) => bar(page).getByRole('button', { name: 'Lùi' });
const homeBtn = (page: Page) => bar(page).getByRole('button', { name: 'Về màn đầu' });
const code = (page: Page) => page.getByTestId('frame-code');
const name = (page: Page) => page.getByTestId('frame-name');
const radio = (page: Page, label: 'Sáng' | 'Tối') =>
  bar(page).getByRole('radiogroup', { name: 'Theme app' }).getByRole('radio', { name: label });

/** The prototype frame once its screen has loaded. */
async function screenFrame(page: Page, screen: string): Promise<Frame> {
  await expect(page.locator('iframe.phone__frame')).toHaveAttribute('src', new RegExp(`/screens/${screen}/index\\.html$`));
  await expect
    .poll(() => page.frames().find((f) => f.url().endsWith(`/screens/${screen}/index.html`)))
    .toBeTruthy();
  const frame = page.frames().find((f) => f.url().endsWith(`/screens/${screen}/index.html`))!;
  await frame.waitForLoadState('load');
  // The navigation script is injected before </body>; wait until it runs.
  await expect.poll(() => frame.evaluate(() => document.readyState)).toBe('complete');
  return frame;
}

async function openPrototype(page: Page): Promise<string> {
  const { url } = await api.enable();
  // Wait for the push channel so tests that turn LAN off do not depend on timing.
  const events = page.waitForEvent('websocket', (ws) => ws.url().endsWith('/api/lan/events'));
  await page.goto(url);
  // The server swapped ?t= for the session cookie and redirected to the bare /m/ URL.
  expect(page.url()).toBe(`${E2E_LAN_ORIGIN}${PHONE_PATH}`);
  await expect(code(page)).toHaveText('S06');
  await screenFrame(page, 'S06');
  await events;
  return url;
}

async function tapInFrame(page: Page, button: string) {
  await page.frameLocator('iframe.phone__frame').getByRole('button', { name: button }).tap();
}

test.describe('AC12 điện thoại, default', () => {
  test('mở link LAN thật thấy màn bắt đầu S06 trong iframe 412×835, thanh 56 và vùng an toàn 24', async ({ page }) => {
    const url = await openPrototype(page);
    expect(url).toMatch(new RegExp(`^${E2E_LAN_ORIGIN}${PHONE_PATH}\\?t=[\\w-]{43}$`));
    expect(page.viewportSize()).toEqual(VIEWPORT);

    const iframe = page.locator('iframe.phone__frame');
    await expect(iframe).toHaveAttribute('src', new RegExp(`^${E2E_LAN_FRAME_ORIGIN}/__lan/starnest/hoc-lai-o-to/screens/S06/index\\.html$`));
    await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin');
    const frameBox = (await iframe.boundingBox())!;
    expect(frameBox.width).toBe(412);
    expect(frameBox.height).toBe(VIEWPORT.height - BAR - SAFE);
    expect(frameBox.height).toBe(835);
    expect(frameBox.y).toBe(0);

    const barBox = (await bar(page).boundingBox())!;
    expect(barBox.height).toBe(BAR);
    expect(barBox.width).toBe(412);
    expect(barBox.y).toBe(835);
    const safeBox = (await page.locator('.safe').boundingBox())!;
    expect(safeBox.height).toBe(SAFE);
    expect(safeBox.y + safeBox.height).toBe(VIEWPORT.height);

    await expect(backBtn(page)).toBeDisabled();
    await expect(homeBtn(page)).toBeEnabled();
    await expect(code(page)).toHaveText('S06');
    await expect(code(page)).toHaveCSS('font-family', /mono|Menlo|SF Mono/i);
    await expect(name(page)).toHaveText('Bài học');
    await expect(radio(page, 'Sáng')).toHaveAttribute('aria-checked', 'true');
    await expect(radio(page, 'Tối')).toHaveAttribute('aria-checked', 'false');
  });

  test('mọi phần tử bấm được của chrome ≥ 48×48, không có control góp ý hay Inspect', async ({ page }) => {
    await openPrototype(page);
    const clickable = page.locator('button, a[href], [role="button"], [role="radio"], input, select, [tabindex="0"]');
    const count = await clickable.count();
    expect(count).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < count; i++) {
      const box = (await clickable.nth(i).boundingBox())!;
      expect(box.width, `phần tử ${i}`).toBeGreaterThanOrEqual(48);
      expect(box.height, `phần tử ${i}`).toBeGreaterThanOrEqual(48);
    }
    await expect(page.getByText(/góp ý|inspect|comment|bình luận/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /góp ý|inspect|comment|bình luận/i })).toHaveCount(0);
  });
});

test.describe('AC13 điện thoại, điều hướng', () => {
  test('chạm data-nav chuyển màn, Lùi và Về màn đầu', async ({ page }) => {
    await openPrototype(page);

    await tapInFrame(page, 'Bài tiếp theo');
    await expect(code(page)).toHaveText('S07');
    await expect(name(page)).toHaveText('Chi tiết bài học');
    await expect(backBtn(page)).toBeEnabled();
    await screenFrame(page, 'S07');

    await backBtn(page).tap();
    await expect(code(page)).toHaveText('S06');
    await expect(name(page)).toHaveText('Bài học');
    await expect(backBtn(page)).toBeDisabled();
    await screenFrame(page, 'S06');

    // S06 -> S07 -> S06 (data-nav="S06" pushes), then home resets the history.
    await tapInFrame(page, 'Bài tiếp theo');
    await screenFrame(page, 'S07');
    await tapInFrame(page, 'Quay lại');
    await expect(code(page)).toHaveText('S06');
    await expect(backBtn(page)).toBeEnabled();
    await screenFrame(page, 'S06');
    await tapInFrame(page, 'Bài tiếp theo');
    await expect(code(page)).toHaveText('S07');
    await homeBtn(page).tap();
    await expect(code(page)).toHaveText('S06');
    await expect(backBtn(page)).toBeDisabled();
  });

  test("data-nav='back' lùi lịch sử", async ({ page }) => {
    await openPrototype(page);
    await tapInFrame(page, 'Bài tiếp theo');
    const frame = await screenFrame(page, 'S07');
    // The fixture has no back link; add one to the live frame document.
    await frame.evaluate(() => {
      const el = document.createElement('button');
      el.type = 'button';
      el.dataset.nav = 'back';
      el.textContent = 'Lùi trong frame';
      document.body.append(el);
    });
    await page.frameLocator('iframe.phone__frame').getByRole('button', { name: 'Lùi trong frame' }).tap();
    await expect(code(page)).toHaveText('S06');
    await expect(backBtn(page)).toBeDisabled();
  });

  test('màn đích không tồn tại thì toast "<mã> chưa có" và ở lại màn hiện tại', async ({ page }) => {
    await openPrototype(page);
    await tapInFrame(page, 'Bài tiếp theo');
    await screenFrame(page, 'S07');
    await tapInFrame(page, 'Bài kế (chưa có)');
    await expect(page.getByRole('status').filter({ hasText: 'S08 chưa có' })).toBeVisible();
    await expect(code(page)).toHaveText('S07');
    await expect(name(page)).toHaveText('Chi tiết bài học');
    await expect(page.locator('iframe.phone__frame')).toHaveAttribute('src', /\/screens\/S07\/index\.html$/);
  });

  test('chuyển cảnh trượt 240 ms', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __slides: number[] };
      w.__slides = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (keyframes, options) {
        const duration = typeof options === 'number' ? options : Number(options?.duration);
        w.__slides.push(duration);
        return animate.call(this, keyframes, options);
      };
    });
    await openPrototype(page);
    await tapInFrame(page, 'Bài tiếp theo');
    await screenFrame(page, 'S07');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __slides: number[] }).__slides)).toContain(240);
  });

  test('prefers-reduced-motion thì không có chuyển cảnh trượt', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const w = window as unknown as { __slides: number[] };
      w.__slides = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (keyframes, options) {
        w.__slides.push(typeof options === 'number' ? options : Number(options?.duration));
        return animate.call(this, keyframes, options);
      };
    });
    await openPrototype(page);
    await tapInFrame(page, 'Bài tiếp theo');
    await expect(code(page)).toHaveText('S07');
    await screenFrame(page, 'S07');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __slides: number[] }).__slides)).toEqual([]);
  });

  test('cha bỏ qua postMessage không đến từ origin frame LAN', async ({ page }) => {
    await openPrototype(page);
    // Same shape as the frame script message, but sent from the app origin itself.
    await page.evaluate(() => window.postMessage({ version: 1, type: 'nav', target: 'S07' }, '*'));
    await page.waitForTimeout(300);
    await expect(code(page)).toHaveText('S06');
    await expect(backBtn(page)).toBeDisabled();
  });
});

test.describe('AC14 điện thoại, app-dark', () => {
  test('Tối đặt data-theme=dark trong frame, chrome không đổi, Sáng trả về light', async ({ page }) => {
    await openPrototype(page);
    const frame = await screenFrame(page, 'S06');
    const theme = () => frame.evaluate(() => document.documentElement.getAttribute('data-theme'));
    const chrome = () =>
      page.evaluate(() => {
        const pick = (sel: string) => {
          const el = document.querySelector(sel)!;
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return [s.backgroundColor, s.color, s.borderTopColor, r.x, r.y, r.width, r.height].join('|');
        };
        return { bar: pick('.mbar'), safe: pick('.safe'), handle: pick('.safe i') };
      });

    expect(await theme()).toBe('light');
    const before = await chrome();

    await radio(page, 'Tối').tap();
    await expect.poll(theme).toBe('dark');
    await expect(radio(page, 'Tối')).toHaveAttribute('aria-checked', 'true');
    await expect(radio(page, 'Sáng')).toHaveAttribute('aria-checked', 'false');
    expect(await chrome()).toEqual(before);

    await radio(page, 'Sáng').tap();
    await expect.poll(theme).toBe('light');
    await expect(radio(page, 'Sáng')).toHaveAttribute('aria-checked', 'true');
    await expect(radio(page, 'Tối')).toHaveAttribute('aria-checked', 'false');
    expect(await chrome()).toEqual(before);
  });

  test('theme app đang chọn giữ nguyên khi sang màn mới', async ({ page }) => {
    await openPrototype(page);
    await radio(page, 'Tối').tap();
    await tapInFrame(page, 'Bài tiếp theo');
    const frame = await screenFrame(page, 'S07');
    await expect.poll(() => frame.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  });
});

/** Shared checks of the expired / invalid-token screens (AC15, AC16). */
async function expectStateScreen(
  page: Page,
  s: { title: string; text: string; steps: string[]; chip: string },
) {
  await expect(page.getByRole('heading', { name: s.title })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByText(s.text, { exact: true })).toBeVisible();
  await expect(page.locator('ol.steps li')).toHaveText(s.steps);
  const chip = page.locator('.codechip');
  await expect(chip).toHaveText(s.chip);
  await expect(chip).toHaveCSS('font-family', /mono|Menlo|SF Mono/i);

  const retry = page.getByRole('button', { name: 'Thử lại' });
  const box = (await retry.boundingBox())!;
  expect(box.x).toBe(16);
  expect(box.width).toBe(VIEWPORT.width - 2 * 16);
  expect(box.height).toBeGreaterThanOrEqual(48);
  expect(box.y).toBeGreaterThanOrEqual(VIEWPORT.height / 2);
  expect(box.y + box.height).toBeLessThanOrEqual(VIEWPORT.height);
}

/** Counts loads of the phone page /m/<ws>/<p> (the server answers 401 with the state page itself). */
function countPageLoads(page: Page): () => number {
  let n = 0;
  page.on('request', (req) => {
    if (req.resourceType() === 'document' && new URL(req.url()).pathname === PHONE_PATH) n++;
  });
  return () => n;
}

const INVALID = {
  title: 'Link không hợp lệ',
  text: 'Link thiếu hoặc sai token.',
  steps: [
    'Trên Mac, mở hộp thoại Xem qua LAN và chép lại link đầy đủ.',
    'Mở link mới trên điện thoại rồi bấm Thử lại.',
  ],
  chip: 'LAN_TOKEN_INVALID',
};

const EXPIRED = {
  title: 'Link xem qua LAN đã hết hạn',
  text: 'Studio tự tắt xem qua LAN sau 2 giờ, hoặc ai đó đã tắt.',
  steps: [
    'Trên Mac, mở hộp thoại Xem qua LAN rồi bật lại.',
    'Quét mã QR mới hoặc mở link mới, rồi bấm Thử lại.',
  ],
  chip: 'LAN_LINK_EXPIRED',
};

test.describe('AC15 điện thoại, invalid-token', () => {
  for (const [label, query] of [
    ['thiếu token', ''],
    ['token sai', '?t=sai-token-khong-hop-le'],
  ] as const) {
    test(`${label}: 401, không có frame, hiện Link không hợp lệ, Thử lại tải lại trang`, async ({ page }) => {
      await api.enable();
      const calls = countPageLoads(page);
      const res = await page.goto(`${E2E_LAN_ORIGIN}${PHONE_PATH}${query}`);
      expect(res?.status()).toBe(401);
      await expectStateScreen(page, INVALID);
      const before = calls();
      expect(before).toBeGreaterThanOrEqual(1);

      await page.getByRole('button', { name: 'Thử lại' }).tap();
      await expect.poll(calls).toBe(before + 1);
      await expectStateScreen(page, INVALID);
    });
  }
});

test.describe('AC16 điện thoại, expired', () => {
  test('bật lại để có phiên mới, mở link cũ thì 401 và hiện link đã hết hạn', async ({ page }) => {
    const { url: oldUrl } = await api.enable();
    const { url: newUrl } = await api.enable();
    expect(newUrl).not.toBe(oldUrl);

    const calls = countPageLoads(page);
    const res = await page.goto(oldUrl);
    expect(res?.status()).toBe(401);
    await expectStateScreen(page, EXPIRED);
    const before = calls();
    await page.getByRole('button', { name: 'Thử lại' }).tap();
    await expect.poll(calls).toBe(before + 1);
    await expectStateScreen(page, EXPIRED);
  });

  test('đang xem mà tới expiresAt thì chuyển sang hết hạn', async ({ page }) => {
    await page.clock.install();
    await openPrototype(page);
    await page.clock.fastForward('02:00:01');
    await expectStateScreen(page, EXPIRED);
  });

  test('đang xem mà LAN bị bật lại (phiên cũ bị thu hồi) thì WS báo lan.closed và chuyển ngay sang hết hạn', async ({ page }) => {
    await openPrototype(page);
    await api.enable();
    await expectStateScreen(page, EXPIRED);
    // The old cookie no longer opens the shell.
    expect((await page.request.get(`${E2E_LAN_ORIGIN}${PHONE_PATH}`)).status()).toBe(401);
  });

  test('đang xem mà LAN bị tắt thì WS báo lan.closed và chuyển ngay sang hết hạn', async ({ page }) => {
    await openPrototype(page);
    await api.disable();
    await expectStateScreen(page, EXPIRED);
  });
});
