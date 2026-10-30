import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API_PORT, WS } from './support/env.js';
import { frameSlot, openCanvas, rectOf, settle, zoomPercent } from './support/canvas.js';
import { getChecks, markPage, expectNoReload, overrideChecks, readScreen, resetChecksProject, screenJsonPath, quietServer, seedChecksProject, studioCli, type ChecksOverride } from './support/checks.js';
import { commentFiles, readComment, writeComment } from './support/comments.js';
import { nodeIn } from './support/live.js';
import { ensureWorkspace, projectDir, request, seedSample, waitFor, waitForSnapshots } from './support/studio.js';

// E8: tab Kiểm (AC11, AC12, AC13, AC14), cổng chặn và hộp thoại Miễn trừ (AC15, AC16), CLI trong tiến trình con
// (AC19, AC24, AC26, AC28) và ảnh chuẩn Studio sáng và tối (AC17). Mỗi nhóm có project riêng dựng từ packages/checks/fixtures:
// S01 chỉ lỗi ở Tối, S02 sạch, S03 có 2 lỗi Chặn ở Sáng và 1 ở Tối (xem support/checks.ts).
const FIXED_NOW = new Date('2026-10-29T12:00:00+07:00');
// `stylePath: []` tắt file ẩn số lỗi Chặn ở playwright.config.ts: ảnh chuẩn của e8 phải có chấm đỏ và số trên tab.
const SCREENSHOT = { maxDiffPixelRatio: 0.002, stylePath: [] as string[] };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
});

const panel = (page: Page) => page.getByTestId('check-panel');
const rows = (page: Page) => panel(page).getByTestId('check-row');
const label = (page: Page, frame: string) => page.locator(`[data-label="${frame}"]`);
const kiemTab = (page: Page) => page.getByRole('tab', { name: /Kiểm/ });
const infoTab = (page: Page) => page.getByRole('tab', { name: 'Thông tin' });
const appTheme = (page: Page, name: 'Sáng' | 'Tối') => page.getByRole('radiogroup', { name: 'Theme app' }).getByRole('radio', { name });

async function selectFrame(page: Page, frame: string): Promise<void> {
  await label(page, frame).click();
  await expect(label(page, frame)).toBeVisible();
}

async function openChecksTab(page: Page, frame: string | null): Promise<void> {
  if (frame) await selectFrame(page, frame);
  await kiemTab(page).click();
  await expect(panel(page)).toBeVisible();
}

/** Che giờ chạy và thời gian tương đối của miễn trừ: thay đổi theo từng lần chạy nên không đưa vào ảnh chuẩn. */
const volatile = (page: Page): Locator[] => [page.locator('.check__meta'), page.locator('.waived__by')];

async function shoot(page: Page, name: string, scheme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
  await page.waitForTimeout(250);
  await expect(page).toHaveScreenshot(`${name}-${scheme}.png`, { ...SCREENSHOT, mask: volatile(page) });
}

/** Chụp một trạng thái ở Studio sáng rồi tối. */
async function shootBoth(page: Page, name: string): Promise<void> {
  await shoot(page, name, 'light');
  await shoot(page, name, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
}

// ------------------------------------------------------------------------------------------------------------------
test.describe('AC11 + AC14: tab Kiểm và chấm đỏ trên nhãn frame', () => {
  const P = 'kiem-ac11';
  test.beforeAll(async () => {
    test.setTimeout(420_000);
    await seedChecksProject(P);
  });
  test.afterAll(() => resetChecksProject(P));

  test('AC11: chọn frame thì nhóm Chặn / Nên sửa / Gợi ý có số đếm, lỗi của mọi theme; số Chặn nằm trên tab', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S03');
    await expect(panel(page)).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('group-block').locator('.cgroup__count')).toHaveText('3');
    await expect(page.getByTestId('group-should').locator('.cgroup__count')).toHaveText('0');
    await expect(page.getByTestId('group-hint').locator('.cgroup__count')).toHaveText('0');
    await expect(page.getByTestId('group-block').locator('.cgroup__head')).toContainText('Chặn');
    await expect(page.getByTestId('group-should').locator('.cgroup__head')).toContainText('Nên sửa');
    await expect(page.getByTestId('group-hint').locator('.cgroup__head')).toContainText('Gợi ý');
    await expect(rows(page)).toHaveCount(3);
    expect(await rows(page).evaluateAll((list) => list.map((row) => `${row.getAttribute('data-theme')}:${row.getAttribute('data-node')}`).sort())).toEqual(['dark:S03.c', 'light:S03.a', 'light:S03.b']);
    await expect(page.getByTestId('check-tab-count')).toHaveText('3');
    await expect(page.getByTestId('check-tab-count')).toHaveAttribute('aria-label', '3 lỗi Chặn');
    await shootBoth(page, 'e8-check-panel');
  });

  test('AC11: dòng thu gọn cao 28 đến 32 px, có mã luật, mô tả ngắn, data-node và chip theme Sáng / Tối', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S03');
    for (const row of await rows(page).all()) {
      const box = await rectOf(row.locator('.irow'));
      expect(box.height).toBeGreaterThanOrEqual(28);
      expect(box.height).toBeLessThanOrEqual(32);
    }
    const first = rows(page).locator('xpath=self::*[@data-theme="light"]').first();
    await expect(first.locator('.irow__rule')).toHaveText('C-A11Y-01');
    await expect(first.locator('.irow__desc')).not.toBeEmpty();
    await expect(first.locator('.irow__node')).toHaveText(/^S03\.[ab]$/);
    await expect(first.getByRole('img', { name: 'Sáng' })).toBeVisible();
    await expect(rows(page).locator('xpath=self::*[@data-theme="dark"]').getByRole('img', { name: 'Tối' })).toBeVisible();
  });

  test('AC11: dòng mở rộng có mã luật, theme, data-node, đo, mong đợi, gợi ý sửa; nút Miễn trừ; nút chép token cao 28 px', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S03');
    const row = rows(page).locator('xpath=self::*[@data-theme="dark"]').first();
    await row.locator('.irow').click();
    await expect(row.locator('.irow')).toHaveAttribute('aria-expanded', 'true');
    await expect(row.locator('.irow__rule')).toHaveText('C-A11Y-01');
    await expect(row.getByRole('img', { name: 'Tối' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Chép data-node S03.c' })).toBeVisible();
    await expect(row.locator('.measure__cell').nth(0).locator('dt')).toHaveText('Đo');
    await expect(row.locator('.measure__cell').nth(0).locator('dd')).not.toBeEmpty();
    await expect(row.locator('.measure__cell').nth(1).locator('dt')).toHaveText('Mong đợi');
    await expect(row.locator('.measure__cell').nth(1).locator('dd')).not.toBeEmpty();
    await expect(row.locator('.fixhint')).toBeVisible();
    await expect(row.getByRole('button', { name: 'Miễn trừ' })).toBeVisible();
    const copy = row.getByRole('button', { name: /^Chép token / });
    expect((await rectOf(copy)).height).toBeCloseTo(28, 0);
    await shootBoth(page, 'e8-check-row-open');
  });

  test('AC11: không chọn gì thì hiện lỗi cả project, nhóm theo frame; tab Kiểm có số Chặn của cả project', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await kiemTab(page).click();
    await expect(page.locator('.check__scope')).toContainText('cả project');
    await expect(panel(page)).toHaveAttribute('data-state', 'ready');
    const block = page.getByTestId('group-block');
    await expect(block.locator('.cgroup__count')).toHaveText('4');
    await expect(block.locator('.cgroup__sub')).toHaveText([/S01\s*1/, /S03\s*3/]);
    await expect(page.getByTestId('check-tab-count')).toHaveText('4');
    await shootBoth(page, 'e8-check-project');
  });

  test('AC14: nhãn frame có chấm đỏ ghi tổng lỗi Chặn mọi theme; tooltip chia theo theme; frame sạch không có chấm', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    const s03 = label(page, 'S03').getByTestId('frame-blocking');
    await expect(s03).toHaveText(/^3/);
    await s03.hover();
    await expect(s03.getByRole('tooltip')).toHaveText('2 ở Sáng, 1 ở Tối');
    await expect(s03).toHaveAttribute('aria-label', '3 lỗi Chặn: 2 ở Sáng, 1 ở Tối');
    await expect(label(page, 'S01').getByTestId('frame-blocking')).toHaveText(/^1/);
    await label(page, 'S01').getByTestId('frame-blocking').hover();
    await expect(label(page, 'S01').getByRole('tooltip')).toHaveText('1 ở Tối');
    await expect(label(page, 'S02')).toBeVisible();
    await expect(label(page, 'S02').getByTestId('frame-blocking')).toHaveCount(0);
    await expect(label(page, 'S02').getByTestId('frame-checking')).toHaveCount(0);
  });

  test('AC14: khi bộ kiểm đang chạy cho frame, chấm thành vòng nhỏ; xong thì về số', async ({ page }) => {
    const override: ChecksOverride = { mode: 'real' };
    await overrideChecks(page, override);
    await openCanvas(page, '', WS, P);
    await expect(label(page, 'S03').getByTestId('frame-blocking')).toBeVisible();
    override.mode = 'running';
    await touchFrame(P, 'S03');
    await expect(label(page, 'S03').getByTestId('frame-checking')).toBeVisible();
    await expect(label(page, 'S03').getByTestId('frame-blocking')).toHaveCount(0);
    override.mode = 'real';
    await touchFrame(P, 'S03');
    await expect(label(page, 'S03').getByTestId('frame-blocking')).toHaveText(/^3/, { timeout: 15_000 });
    await expect(label(page, 'S03').getByTestId('frame-checking')).toHaveCount(0);
  });
});

/** Đổi nội dung HTML của frame (một dòng chú thích) để core dựng phiên bản mới và chạy lại bộ kiểm. */
async function touchFrame(project: string, screen: string): Promise<void> {
  const file = join(projectDir(WS, project), 'screens', screen, 'index.html');
  const html = await readFile(file, 'utf8');
  await writeFile(file, html.replace(/<!-- n\d+ -->\n?/, '').replace('</body>', `<!-- n${Date.now()} -->\n</body>`));
}

// ------------------------------------------------------------------------------------------------------------------
test.describe('AC12: các trạng thái của panel Kiểm', () => {
  const P = 'kiem-ac12';
  test.beforeAll(async () => {
    test.setTimeout(420_000);
    await seedChecksProject(P);
  });
  test.afterAll(() => resetChecksProject(P));

  test('AC12: đang chạy lần đầu chưa có kết quả: khung xương, không dòng lỗi', async ({ page }) => {
    await overrideChecks(page, { mode: 'first' });
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S03');
    await expect(panel(page)).toHaveAttribute('data-state', 'running-first');
    await expect(panel(page).locator('.sk-group').first()).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await expect(panel(page).getByRole('status').first()).toContainText('Đang kiểm S03');
    await shootBoth(page, 'e8-check-running-first');
  });

  test('AC12: đang chạy mà đã có kết quả cũ: giữ kết quả cũ ở opacity giảm, không spinner', async ({ page }) => {
    const override: ChecksOverride = { mode: 'real' };
    await overrideChecks(page, override);
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S03');
    await expect(rows(page)).toHaveCount(3);
    override.mode = 'running';
    await touchFrame(P, 'S03');
    await expect(panel(page)).toHaveAttribute('data-state', 'running');
    await expect(rows(page)).toHaveCount(3);
    const opacity = await panel(page).locator('.check__body').evaluate((element) => Number.parseFloat(getComputedStyle(element).opacity));
    expect(opacity).toBeLessThan(1);
    expect(opacity).toBeGreaterThan(0);
    await expect(panel(page).locator('.ring, .spinner, [role="progressbar"]')).toHaveCount(0);
    await expect(panel(page).locator('.spin-line')).toContainText('Đang kiểm lại S03');
    await shootBoth(page, 'e8-check-running');
    override.mode = 'real';
    await touchFrame(P, 'S03');
    await expect(panel(page)).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
  });

  test('AC12: không có lỗi: đúng một dòng "Không có lỗi", không minh hoạ', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S02');
    await expect(panel(page)).toHaveAttribute('data-state', 'ready');
    const clean = panel(page).locator('.check-clean');
    await expect(clean).toHaveText('Không có lỗi');
    await expect(clean.locator(':scope > *')).toHaveCount(1);
    await expect(clean.locator('img, picture, canvas')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(0);
    await shootBoth(page, 'e8-check-clean');
  });
});

// ------------------------------------------------------------------------------------------------------------------
test.describe('AC12: bộ kiểm lỗi và cập nhật không tải lại', () => {
  const P = 'kiem-live';
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    test.setTimeout(420_000);
    await seedChecksProject(P);
  });
  test.afterAll(() => resetChecksProject(P));

  test('AC12: file lỗi thì panel hiện mã và lý do lấy từ frame.error; sửa lại file thì panel tự bình thường, không tải lại', async ({ page }) => {
    const file = join(projectDir(WS, P), 'screens/S03/index.html');
    const original = await readFile(file, 'utf8');
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S03');
    await expect(rows(page)).toHaveCount(3);
    await markPage(page);

    await rm(file);
    const error = page.getByTestId('checker-error');
    await expect(error).toBeVisible({ timeout: 15_000 });
    await expect(panel(page)).toHaveAttribute('data-state', 'error');
    const record = (await getChecks(P)).frames['S03']?.themes['light']?.error;
    expect(record?.code).toBeTruthy();
    await expect(error).toContainText('Không chạy được bộ kiểm cho S03');
    await expect(error).toContainText(record?.code as string);
    await expect(error).toContainText(record?.message as string);
    await expect(error).toContainText('studio check');
    await shootBoth(page, 'e8-check-error');

    await writeFile(file, original);
    await expect(error).toHaveCount(0, { timeout: 15_000 });
    await expect(rows(page)).toHaveCount(3);
    await expectNoReload(page);
  });

  test('AC12: sửa HTML cho hết lỗi thì panel, số trên tab và chấm đỏ tự cập nhật khi nhận frame.checks, không tải lại', async ({ page }) => {
    const file = join(projectDir(WS, P), 'screens/S01/index.html');
    const original = await readFile(file, 'utf8');
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S01');
    await expect(rows(page)).toHaveCount(1);
    await expect(label(page, 'S01').getByTestId('frame-blocking')).toBeVisible();
    await markPage(page);

    await writeFile(file, original.replace('t-body sample-dim', 't-body'));
    await expect(panel(page).locator('.check-clean')).toHaveText('Không có lỗi', { timeout: 15_000 });
    await expect(label(page, 'S01').getByTestId('frame-blocking')).toHaveCount(0);
    await expect(page.getByTestId('check-tab-count')).toHaveCount(0);

    await writeFile(file, original);
    await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
    await expect(label(page, 'S01').getByTestId('frame-blocking')).toHaveText(/^1/);
    await expectNoReload(page);
  });
});

// ------------------------------------------------------------------------------------------------------------------
test.describe('AC13: bấm lỗi chỉ có ở theme tối khi canvas đang ở theme sáng', () => {
  const P = 'kiem-ac13';
  test.beforeAll(async () => {
    test.setTimeout(420_000);
    await seedChecksProject(P);
  });
  test.afterAll(() => resetChecksProject(P));

  test('AC13: camera bay tới frame và chạy iframe thật, công tắc Theme app chuyển sang Tối, viền .violation 2 px đứt nét khớp phần tử ≤ 1 px', async ({ page }) => {
    await openCanvas(page, 'z=0.12&cx=206&cy=457', WS, P);
    await expect(appTheme(page, 'Sáng')).toBeChecked();
    await openChecksTab(page, 'S01');
    await expect(rows(page)).toHaveCount(1);
    const row = rows(page).first();
    await expect(row).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('violation')).toHaveCount(0);
    expect(await zoomPercent(page)).toBeLessThan(35);

    await row.locator('.irow').click();
    await expect(appTheme(page, 'Tối')).toBeChecked();
    await expect(frameSlot(page, 'S01').locator('iframe')).toHaveCSS('opacity', '1');
    await expect(frameSlot(page, 'S01').locator('img')).toHaveCount(0);
    await settle(page);
    expect(await zoomPercent(page)).toBeGreaterThanOrEqual(35);
    await expect(page.frameLocator('.frame-slot[data-frame="S01"] iframe').locator('html')).toHaveAttribute('data-theme', 'dark');

    const violation = page.getByTestId('violation');
    await expect(violation).toBeVisible();
    await expect(violation).toHaveAttribute('data-rule', 'C-A11Y-01');
    await expect(violation.locator('.violation__tag')).toHaveText('C-A11Y-01');
    const style = await violation.evaluate((element) => {
      // Viền của component .violation là ::after (đặt cách hộp phần tử một khoảng cố định), hộp của chính .violation là hộp phần tử.
      const css = getComputedStyle(element, '::after');
      return { width: css.borderTopWidth, style: css.borderTopStyle, color: css.borderTopColor };
    });
    expect(style.width).toBe('2px');
    expect(style.style).toBe('dashed');
    const errorColor = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-error)';
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });
    expect(style.color).toBe(errorColor);

    const target = await rectOf(nodeIn(page, 'S01', 'S01.intro'));
    const drawn = await rectOf(violation);
    for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(drawn[key] - target[key]), key).toBeLessThanOrEqual(1);
    await shootBoth(page, 'e8-violation');
  });

  test('AC13: bấm lại dòng đó thì gập và bỏ viền; theme app giữ nguyên Tối', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await openChecksTab(page, 'S01');
    await rows(page).first().locator('.irow').click();
    await expect(page.getByTestId('violation')).toBeVisible();
    await rows(page).first().locator('.irow').click();
    await expect(page.getByTestId('violation')).toHaveCount(0);
    await expect(appTheme(page, 'Tối')).toBeChecked();
  });
});

// ------------------------------------------------------------------------------------------------------------------
test.describe('AC15 + AC16: control Trạng thái, cổng chặn và hộp thoại Miễn trừ', () => {
  const P = 'kiem-gate';
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    test.setTimeout(420_000);
    await seedChecksProject(P);
  });
  test.afterAll(() => resetChecksProject(P));

  const statusChip = (page: Page) => page.getByTestId('status-control').getByRole('button').first();
  const dialog = (page: Page) => page.getByRole('dialog', { name: 'Miễn trừ lỗi' });
  const notice = (page: Page) => page.getByTestId('status-blocked');

  async function chooseStatus(page: Page, name: string): Promise<void> {
    await statusChip(page).click();
    await page.getByRole('menuitemradio', { name }).click();
  }

  test('AC15: control Trạng thái có bốn nhãn Nháp / Chờ duyệt / Cần sửa / Đã duyệt; không còn chuỗi "Đang review"', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await selectFrame(page, 'S03');
    await infoTab(page).click();
    await expect(statusChip(page)).toContainText('Nháp');
    await statusChip(page).click();
    await expect(page.getByRole('menuitemradio')).toHaveText(['Nháp', 'Chờ duyệt', 'Cần sửa', 'Đã duyệt']);
    await expect(page.getByText('Đang review')).toHaveCount(0);
    await shootBoth(page, 'e8-status-menu');
    await page.keyboard.press('Escape');
  });

  test('AC15: đổi sang Cần sửa được ngay (không qua cổng) và ghi vào screen.json', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await selectFrame(page, 'S03');
    await infoTab(page).click();
    await chooseStatus(page, 'Cần sửa');
    await expect(statusChip(page)).toContainText('Cần sửa');
    await expect.poll(async () => (await readScreen(P, 'S03'))['status']).toBe('changes-requested');
    await chooseStatus(page, 'Nháp');
    await expect.poll(async () => (await readScreen(P, 'S03'))['status']).toBe('draft');
  });

  test('AC15: chọn Chờ duyệt khi còn lỗi Chặn: 409 GATE_BLOCKED kèm số theo theme và danh sách, thông báo, screen.json không đổi', async ({ page }) => {
    const before = await readFile(screenJsonPath(P, 'S03'), 'utf8');
    await openCanvas(page, '', WS, P);
    await selectFrame(page, 'S03');
    await infoTab(page).click();
    const rejected = page.waitForResponse((response) => response.url().endsWith('/frames/S03/status') && response.request().method() === 'POST');
    await chooseStatus(page, 'Chờ duyệt');
    const response = await rejected;
    expect(response.status()).toBe(409);
    const body = (await response.json()) as { code: string; counts: Record<string, number>; blocking: Array<{ rule: string; theme: string; node?: string; frame: string }> };
    expect(body.code).toBe('GATE_BLOCKED');
    expect(body.counts).toEqual({ light: 2, dark: 1 });
    expect(body.blocking).toHaveLength(3);
    expect(body.blocking.map((item) => `${item.theme}:${item.node}`).sort()).toEqual(['dark:S03.c', 'light:S03.a', 'light:S03.b']);

    await expect(notice(page)).toHaveText(/Chưa chuyển được sang Chờ duyệt\. Còn 3 lỗi Chặn: 2 ở Sáng, 1 ở Tối\./);
    await expect(notice(page).getByRole('button', { name: 'Xem lỗi Chặn' })).toBeVisible();
    await expect(notice(page).getByRole('button', { name: 'Miễn trừ' })).toBeVisible();
    await expect(statusChip(page)).toContainText('Nháp');
    expect(await readFile(screenJsonPath(P, 'S03'), 'utf8')).toBe(before);
    await shootBoth(page, 'e8-status-blocked');
  });

  test('AC15: "Xem lỗi Chặn" chuyển sang tab Kiểm và lọc về nhóm Chặn; "Bỏ lọc" trả đủ nhóm', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await selectFrame(page, 'S03');
    await infoTab(page).click();
    await chooseStatus(page, 'Chờ duyệt');
    await notice(page).getByRole('button', { name: 'Xem lỗi Chặn' }).click();
    await expect(kiemTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('check-only-block')).toBeVisible();
    await expect(page.getByTestId('group-block')).toBeVisible();
    await expect(page.getByTestId('group-should')).toHaveCount(0);
    await expect(page.getByTestId('group-hint')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(3);
    await page.getByTestId('check-only-block').getByRole('button', { name: 'Bỏ lọc' }).click();
    await expect(page.getByTestId('group-should')).toBeVisible();
  });

  test('AC16: hộp thoại Miễn trừ có tóm tắt lỗi; để trống lý do thì hiện "Cần nhập lý do để miễn trừ." và không ghi gì; Esc đóng', async ({ page }) => {
    const before = await readFile(screenJsonPath(P, 'S03'), 'utf8');
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/waivers')) posts.push(request.url());
    });
    await openCanvas(page, '', WS, P);
    await selectFrame(page, 'S03');
    await infoTab(page).click();
    await chooseStatus(page, 'Chờ duyệt');
    await notice(page).getByRole('button', { name: 'Miễn trừ' }).click();
    const box = dialog(page);
    await expect(box).toBeVisible();
    const summary = box.getByTestId('waiver-summary');
    await expect(box.getByTestId('waiver-rule')).toHaveText('C-A11Y-01');
    await expect(box.getByTestId('waiver-severity')).toHaveText('Chặn');
    await expect(summary).toContainText(/Sáng|Tối/);
    await expect(summary).toContainText(/S03\.[abc]/);
    await expect(summary.locator('.measure__cell').nth(0)).toContainText('Đo');
    await expect(summary.locator('.measure__cell').nth(1)).toContainText('Mong đợi');
    await expect(box.getByLabel(/Lý do/)).toBeFocused();
    await shootBoth(page, 'e8-waiver-dialog');

    await box.getByRole('button', { name: /^Miễn trừ/ }).click();
    await expect(box.getByRole('alert').filter({ hasText: 'Cần nhập lý do để miễn trừ.' })).toBeVisible();
    await shootBoth(page, 'e8-waiver-dialog-empty');
    await box.getByLabel(/Lý do/).fill('   ');
    await page.keyboard.press('Meta+Enter');
    await expect(box.getByRole('alert').filter({ hasText: 'Cần nhập lý do để miễn trừ.' })).toBeVisible();
    expect(posts).toEqual([]);
    expect(await readFile(screenJsonPath(P, 'S03'), 'utf8')).toBe(before);

    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    expect(posts).toEqual([]);
    expect(await readFile(screenJsonPath(P, 'S03'), 'utf8')).toBe(before);
  });

  test('AC16: ⌘Enter xác nhận: ghi {rule, frame, node, reason, by, at} vào waivers, lỗi thành Đã miễn trừ và không tính vào số Chặn; chấm đỏ giảm', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await selectFrame(page, 'S03');
    await infoTab(page).click();
    await chooseStatus(page, 'Chờ duyệt');
    const saved = page.waitForResponse((response) => response.url().endsWith('/frames/S03/waivers') && response.request().method() === 'POST');
    await notice(page).getByRole('button', { name: 'Miễn trừ' }).click();
    const box = dialog(page);
    const node = (await box.getByTestId('waiver-summary').locator('.sum__desc .mono').innerText()).trim();
    await box.getByLabel(/Lý do/).fill('Chữ phụ, đã duyệt với đội thiết kế');
    await page.keyboard.press('Meta+Enter');
    expect((await saved).status()).toBe(201);
    await expect(box).toHaveCount(0);

    const waivers = (await readScreen(P, 'S03'))['waivers'] as Array<Record<string, string>>;
    expect(waivers).toHaveLength(1);
    expect(Object.keys(waivers[0] as object).sort()).toEqual(['at', 'by', 'frame', 'node', 'reason', 'rule']);
    expect(waivers[0]).toMatchObject({ rule: 'C-A11Y-01', frame: 'S03', node, reason: 'Chữ phụ, đã duyệt với đội thiết kế' });
    expect(waivers[0]?.['by']).toBeTruthy();
    expect(Date.parse(waivers[0]?.['at'] as string)).not.toBeNaN();

    await expect(notice(page)).toContainText('Còn 2 lỗi Chặn');
    await expect(label(page, 'S03').getByTestId('frame-blocking')).toHaveText(/^2/);
    await kiemTab(page).click();
    await expect(page.getByTestId('check-tab-count')).toHaveText('2');
    const waived = page.getByTestId('group-waived');
    await expect(waived).toContainText('Đã miễn trừ');
    await expect(waived.getByTestId('waived-row')).toContainText('Chữ phụ, đã duyệt với đội thiết kế');
    await expect(rows(page)).toHaveCount(2);
    await shootBoth(page, 'e8-check-waived');
  });

  test('AC16: REST waivers: lý do rỗng trả 400 REASON_REQUIRED và không ghi', async () => {
    const before = await readFile(screenJsonPath(P, 'S03'), 'utf8');
    const response = await request<{ code: string }>('POST', `/api/projects/${WS}/${P}/frames/S03/waivers`, { rule: 'C-A11Y-01', node: 'S03.c', reason: '  ' });
    expect(response.status).toBe(400);
    expect(response.json.code).toBe('REASON_REQUIRED');
    expect(await readFile(screenJsonPath(P, 'S03'), 'utf8')).toBe(before);
  });

  test('AC16: miễn trừ hết lỗi Chặn rồi chuyển sang Chờ duyệt thành công', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await selectFrame(page, 'S03');
    await infoTab(page).click();
    await chooseStatus(page, 'Chờ duyệt');
    for (const remaining of [1, 0]) {
      await notice(page).getByRole('button', { name: 'Miễn trừ' }).click();
      await dialog(page).getByLabel(/Lý do/).fill(`Chấp nhận lần ${remaining}`);
      await page.keyboard.press('Meta+Enter');
      await expect(dialog(page)).toHaveCount(0);
      if (remaining > 0) await expect(notice(page)).toContainText(`Còn ${remaining} lỗi Chặn`);
    }
    await expect(notice(page)).toHaveCount(0);
    await expect(label(page, 'S03').getByTestId('frame-blocking')).toHaveCount(0);
    expect((await readScreen(P, 'S03'))['waivers']).toHaveLength(3);
    await expect.poll(async () => (await readScreen(P, 'S03'))['status']).toBe('draft');

    await chooseStatus(page, 'Chờ duyệt');
    await expect(statusChip(page)).toContainText('Chờ duyệt');
    await expect(notice(page)).toHaveCount(0);
    await expect.poll(async () => (await readScreen(P, 'S03'))['status']).toBe('in-review');
    await expect(label(page, 'S03').getByTestId('frame-status')).toHaveAttribute('data-status', 'in-review');
  });
});

// ------------------------------------------------------------------------------------------------------------------
test.describe('CLI trong tiến trình con (server đang chạy, CLI đi qua REST)', () => {
  const P = 'kiem-cli';
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    test.setTimeout(420_000);
    await seedChecksProject(P);
  });
  test.afterAll(() => resetChecksProject(P));

  const chipOf = (page: Page, frame: string) => label(page, frame).getByTestId('frame-status');

  test('AC26: studio reply --fixed khi canvas đang mở: trong ≤ 2 s thread chuyển Đã sửa và hiện message của agent có huy hiệu Agent, không tải lại', async ({ page }) => {
    const id = await writeComment(P, { n: 801, frame: 'S01', node: 'S01.title', createdAt: '2026-10-29T11:00:00+07:00', body: 'Chữ tiêu đề hơi nhỏ' });
    await openCanvas(page, 'z=1&cx=206&cy=457', WS, P);
    const pin = page.locator(`[data-testid="comment-pin"][data-pin="${id}"]`);
    await expect(pin).toHaveAttribute('data-status', 'open');
    await pin.click();
    const thread = page.getByRole('dialog', { name: /^Góp ý \d+,/ });
    await expect(thread.getByText('Chữ tiêu đề hơi nhỏ')).toBeVisible();
    await markPage(page);

    const result = await studioCli(['reply', `${WS}/${P}`, id, 'Đã tăng tương phản', '--fixed', '--json'], { STUDIO_AGENT_NAME: 'designer-theory' });
    const started = Date.now();
    expect(result.code, result.stderr).toBe(0);
    await expect(thread.getByText('Đã tăng tương phản')).toBeVisible({ timeout: 2000 });
    expect(Date.now() - started).toBeLessThanOrEqual(2000);
    await expect(thread.getByText('Đã sửa', { exact: true }).first()).toBeVisible({ timeout: 2000 });
    await expect(pin).toHaveAttribute('data-status', 'fixed', { timeout: 2000 });
    await expect(thread.locator('.msg').filter({ hasText: 'Đã tăng tương phản' }).locator('.badge-agent')).toHaveText('Agent');
    await expectNoReload(page);
    const file = await readComment(P, id);
    expect(file.status).toBe('fixed');
    expect(file.messages.at(-1).author).toMatchObject({ kind: 'agent', name: 'designer-theory' });
    expect(await commentFiles(P)).toHaveLength(1);
  });

  test('AC28: studio status S03 in-review khi còn lỗi Chặn: mã 2, stderr GATE_BLOCKED kèm counts và findings, screen.json không đổi, chip giữ nguyên; thêm miễn trừ thì mã 0 và chip thành Chờ duyệt', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await expect(chipOf(page, 'S03')).toHaveAttribute('data-status', 'draft');
    await markPage(page);
    const before = await readFile(screenJsonPath(P, 'S03'), 'utf8');

    const blocked = await studioCli(['status', `${WS}/${P}`, 'S03', 'in-review', '--json']);
    expect(blocked.code).toBe(2);
    expect(blocked.stdout.trim()).toBe('');
    const error = (JSON.parse(blocked.stderr) as { error: { code: string; counts: Record<string, number>; findings: Array<{ rule: string; theme: string; node?: string }> } }).error;
    expect(error.code).toBe('GATE_BLOCKED');
    expect(error.counts).toEqual({ light: 2, dark: 1 });
    expect(error.findings).toHaveLength(3);
    expect(error.findings.map((item) => `${item.theme}:${item.node}`).sort()).toEqual(['dark:S03.c', 'light:S03.a', 'light:S03.b']);
    expect(await readFile(screenJsonPath(P, 'S03'), 'utf8')).toBe(before);
    await page.waitForTimeout(800);
    await expect(chipOf(page, 'S03')).toHaveAttribute('data-status', 'draft');

    for (const [rule, node] of error.findings.map((item) => [item.rule, item.node] as const).filter((item, index, all) => all.findIndex((other) => other[1] === item[1]) === index)) {
      const waived = await request('POST', `/api/projects/${WS}/${P}/frames/S03/waivers`, { rule, node, reason: 'Chấp nhận để thử cổng' });
      expect(waived.status).toBe(201);
    }
    const passed = await studioCli(['status', `${WS}/${P}`, 'S03', 'in-review', '--json']);
    expect(passed.code, passed.stderr).toBe(0);
    await expect(chipOf(page, 'S03')).toHaveAttribute('data-status', 'in-review', { timeout: 3000 });
    expect((await readScreen(P, 'S03'))['status']).toBe('in-review');
    await expectNoReload(page);
  });

  test('AC28: studio status … approved là mã 4 (CLI không được duyệt) và không đổi screen.json', async () => {
    const before = await readFile(screenJsonPath(P, 'S03'), 'utf8');
    const result = await studioCli(['status', `${WS}/${P}`, 'S03', 'approved', '--json']);
    expect(result.code).toBe(4);
    expect(await readFile(screenJsonPath(P, 'S03'), 'utf8')).toBe(before);
  });

  test('screen create: tạo screens/S10 từ tiến trình con; canvas hiện frame mới không tải lại', async ({ page }) => {
    await openCanvas(page, '', WS, P);
    await expect(label(page, 'S10')).toHaveCount(0);
    await markPage(page);
    const result = await studioCli(['screen', 'create', `${WS}/${P}`, 'S10', '--name', 'Màn tạo bằng CLI', '--section', 'sample', '--state', 'het-gio:Hết giờ', '--json']);
    expect(result.code, result.stderr).toBe(0);
    const screen = await readScreen(P, 'S10');
    expect(screen).toMatchObject({ code: 'S10', name: 'Màn tạo bằng CLI', section: 'sample', status: 'draft' });
    expect(screen['states']).toEqual([{ id: 'het-gio', name: 'Hết giờ', file: 'het-gio.html' }]);
    await expect(label(page, 'S10')).toBeVisible({ timeout: 10_000 });
    await expectNoReload(page);
    const again = await studioCli(['screen', 'create', `${WS}/${P}`, 'S10', '--name', 'Trùng', '--section', 'sample', '--json']);
    expect(again.code).toBe(4);
  });

  test('AC24: studio snap --frame S01 --json: PNG 1x và 2x cho mọi theme, 412 × 915 và 824 × 1830, JSON không có base64', async () => {
    const out = await mkdtemp(join(tmpdir(), 'studio-snap-'));
    try {
      const result = await studioCli(['snap', `${WS}/${P}`, '--frame', 'S01', '--out', out, '--json']);
      expect(result.code, result.stderr).toBe(0);
      const json = JSON.parse(result.stdout) as { frame: string; version: string; images: Array<{ theme: string; scale: number; width: number; height: number; path: string }> };
      expect(Object.keys(json).sort()).toEqual(['frame', 'images', 'version']);
      expect(json.frame).toBe('S01');
      expect(json.version).toMatch(/^[0-9a-f]{12}$/);
      expect(json.images.map((image) => `${image.theme}@${image.scale}x`).sort()).toEqual(['dark@1x', 'dark@2x', 'light@1x', 'light@2x']);
      const longest = (value: unknown): number => (typeof value === 'string' ? value.length : value && typeof value === 'object' ? Math.max(0, ...Object.values(value).map(longest)) : 0);
      expect(longest(json)).toBeLessThanOrEqual(1000);
      expect(result.stdout.length).toBeLessThan(2000);
      for (const image of json.images) {
        const header = (await readFile(image.path)).subarray(0, 24);
        expect(header.subarray(1, 4).toString()).toBe('PNG');
        const width = header.readUInt32BE(16);
        const height = header.readUInt32BE(20);
        expect([width, height]).toEqual(image.scale === 1 ? [412, 915] : [824, 1830]);
        expect([image.width, image.height]).toEqual([width, height]);
        expect(image.path.startsWith(out)).toBe(true);
      }
      const dark = await studioCli(['snap', `${WS}/${P}`, '--frame', 'S01', '--theme', 'dark', '--out', out, '--json']);
      expect((JSON.parse(dark.stdout) as { images: Array<{ theme: string }> }).images.map((image) => image.theme)).toEqual(['dark', 'dark']);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  test('AC19: màn approved mà sửa HTML thì về in-review, ghi status-log.jsonl và chip đổi không tải lại; chỉ sửa screen.json (waivers) thì không kích hoạt', async ({ page }) => {
    const screenFile = screenJsonPath(P, 'S02');
    // Duyệt qua API như người dùng (header không khai agent): đường ghi duy nhất được phép đặt approved.
    const approve = await request('POST', `/api/projects/${WS}/${P}/frames/S02/status`, { status: 'approved' });
    expect(approve.status).toBe(200);
    const approved = await readScreen(P, 'S02');
    expect(approved['status']).toBe('approved');
    await openCanvas(page, '', WS, P);
    await expect(chipOf(page, 'S02')).toHaveAttribute('data-status', 'approved', { timeout: 10_000 });
    await markPage(page);

    await writeFile(screenFile, `${JSON.stringify({ ...approved, waivers: [{ rule: 'C-COPY-01', frame: 'S02', node: 'S02.title', reason: 'Thử', by: 'Hải', at: '2026-10-30T10:00:00+07:00' }] }, null, 2)}\n`);
    await page.waitForTimeout(1500);
    expect((await readScreen(P, 'S02'))['status']).toBe('approved');
    await expect(chipOf(page, 'S02')).toHaveAttribute('data-status', 'approved');
    await expect(readFile(join(projectDir(WS, P), '.studio/status-log.jsonl'), 'utf8').catch(() => '')).resolves.not.toContain('"screen":"S02"');

    const htmlFile = join(projectDir(WS, P), 'screens/S02/index.html');
    await writeFile(htmlFile, (await readFile(htmlFile, 'utf8')).replace('Màn tiếp theo', 'Màn tiếp theo (sửa)'));
    await expect(chipOf(page, 'S02')).toHaveAttribute('data-status', 'in-review', { timeout: 10_000 });
    await expectNoReload(page);
    const screen = await readScreen(P, 'S02');
    expect(screen['status']).toBe('in-review');
    expect(Date.parse(screen['updatedAt'] as string)).toBeGreaterThan(Date.parse('2026-10-29T09:00:00+07:00'));
    const log = (await readFile(join(projectDir(WS, P), '.studio/status-log.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as Record<string, string>);
    const entry = log.filter((item) => item['screen'] === 'S02').at(-1);
    expect(entry).toMatchObject({ screen: 'S02', from: 'approved', to: 'in-review', reason: 'file-changed' });
    expect(entry?.['version']).toMatch(/^[0-9a-f]{12}$/);
    expect(Date.parse(entry?.['at'] as string)).not.toBeNaN();
    expect(Object.keys(entry as object).sort()).toEqual(['at', 'from', 'reason', 'screen', 'to', 'version']);
  });
});

// ------------------------------------------------------------------------------------------------------------------
test.describe('AC8: hiệu năng tích hợp S07 của sample-project, 2 theme', () => {
  test('AC8: ghi file xong thì frame.checks của cả hai theme về trong ≤ 3 s; đo 5 lần, lần chậm nhất ≤ 3 s', async () => {
    test.setTimeout(480_000);
    const P = 'do-hieu-nang-ac8';
    await quietServer();
    await ensureWorkspace(WS, 'StarNest');
    await seedSample(WS, P);
    await waitForSnapshots(WS, P);
    await waitForSnapshots(WS, P, 'dark');
    await waitFor(async () => {
      const themes = (await getChecks(P)).frames['S07']?.themes;
      return themes?.light?.status === 'ready' && themes.dark?.status === 'ready';
    }, { timeoutMs: 90_000 });

    const socket = new WebSocket(`ws://127.0.0.1:${API_PORT}/ws`);
    const received: Array<{ at: number; theme: string; version: string; frame: string }> = [];
    socket.addEventListener('message', (message) => {
      const parsed = JSON.parse(String(message.data)) as { event: string; data: { project: string; id: string; theme: string; version: string } };
      if (parsed.event === 'frame.checks' && parsed.data.project === `${WS}/${P}`) received.push({ at: performance.now(), theme: parsed.data.theme, version: parsed.data.version, frame: parsed.data.id });
    });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve());
      socket.addEventListener('error', () => reject(new Error('Không mở được WebSocket')));
    });

    const file = join(projectDir(WS, P), 'screens/S07/index.html');
    const original = await readFile(file, 'utf8');
    const durations: number[] = [];
    try {
      for (let run = 1; run <= 5; run += 1) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        received.length = 0;
        const html = original.replace('</body>', `<!-- do ${run} ${Date.now()} -->\n</body>`);
        const started = performance.now();
        await writeFile(file, html);
        await waitFor(async () => {
          const forS07 = received.filter((item) => item.frame === 'S07');
          const latest = forS07.at(-1)?.version;
          return latest !== undefined && ['light', 'dark'].every((theme) => forS07.some((item) => item.theme === theme && item.version === latest));
        }, { timeoutMs: 15_000, intervalMs: 10 });
        const forS07 = received.filter((item) => item.frame === 'S07');
        const latest = forS07.at(-1)?.version;
        const done = Math.max(...['light', 'dark'].map((theme) => forS07.find((item) => item.theme === theme && item.version === latest)?.at ?? 0));
        durations.push(Math.round(done - started));
      }
    } finally {
      socket.close();
      await resetChecksProject(P);
    }
    test.info().annotations.push({ type: 'AC8', description: `Thời gian S07 2 theme (ms): ${durations.join(', ')}` });
    console.log(`AC8 S07 2 theme, 5 lần (ms): ${durations.join(', ')}`);
    expect(durations).toHaveLength(5);
    expect(Math.max(...durations)).toBeLessThanOrEqual(3000);
  });
});
