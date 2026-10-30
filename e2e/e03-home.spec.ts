import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { E2E_HOME, PROJECT, WS } from './support/env.js';
import { cli, ensureWorkspace, projectDir, request, seedSample, waitForSnapshots, writeProjectFile } from './support/studio.js';

// E3: trang chủ và project. Các test dùng chung một STUDIO_HOME và chạy tuần tự; test đầu cần home còn trống.
// Tên file `e03-` để chạy trước e11 đến e13 (Playwright chạy file theo thứ tự tên), các spec đó tạo workspace.
test.describe.configure({ mode: 'serial' });

const FIXED_NOW = new Date('2026-10-29T12:00:00+07:00');

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
});

const card = (page: Page, name: string) => page.locator('.pcard', { hasText: name });

test.describe('E3-S1: workspace và lưới project', () => {
  test('lần đầu mở chưa có workspace: chỉ có bước tạo workspace, slug tự sinh từ tên (bỏ dấu), tạo xong vào trang chủ rỗng', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tạo workspace đầu tiên' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tạo workspace' })).toBeDisabled();
    await expect(page.getByRole('navigation')).toHaveCount(0);

    await page.getByLabel('Tên', { exact: true }).fill('Việc cá nhân');
    await expect(page.getByLabel('Slug', { exact: true })).toHaveValue('viec-ca-nhan');
    await expect(page.getByText('~/DesignStudio/workspaces/viec-ca-nhan')).toBeVisible();
    await expect(page).toHaveScreenshot('e3-first-run.png');

    await page.getByRole('button', { name: 'Tạo workspace' }).click();
    await expect(page).toHaveURL(/\/viec-ca-nhan$/);
    await expect(page.getByRole('heading', { name: 'Việc cá nhân' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Việc cá nhân/ })).toHaveAttribute('aria-current', 'page');
    // Thư mục workspace thật sự có trên đĩa theo hợp đồng.
    const workspace = JSON.parse(await readFile(join(E2E_HOME, 'workspaces/viec-ca-nhan/workspace.json'), 'utf8')) as { name: string; slug: string };
    expect(workspace).toMatchObject({ name: 'Việc cá nhân', slug: 'viec-ca-nhan' });
  });

  test('workspace rỗng: khối rỗng có câu lệnh giao agent và nút Chép', async ({ page }) => {
    await page.goto('/viec-ca-nhan');
    await expect(page.getByRole('heading', { name: 'Chưa có project nào' })).toBeVisible();
    const command = 'studio project create viec-ca-nhan/ten-project --name "Tên project"';
    await expect(page.getByText(command)).toBeVisible();
    await expect(page).toHaveScreenshot('e3-home-empty.png');
    await page.getByRole('button', { name: 'Chép', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Đã chép' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(command);
  });

  test('tạo workspace thứ hai: slug trùng báo lỗi và không ghi đè; huỷ thì về trang chủ', async ({ page }) => {
    await page.goto('/viec-ca-nhan');
    await page.getByRole('button', { name: 'Workspace', exact: true }).click();
    await page.getByLabel('Tên', { exact: true }).fill('Việc cá nhân');
    await page.getByRole('button', { name: 'Tạo workspace' }).click();
    await expect(page.getByText('Slug đã có, hãy chọn slug khác')).toBeVisible();
    await expect(page.getByLabel('Slug', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: 'Huỷ' }).click();
    await expect(page.getByRole('heading', { name: 'Việc cá nhân' })).toBeVisible();
  });

  test('lưới card: ảnh bìa, tên, nền tảng, số màn, góp ý mở, thời gian tương đối; mở card vào canvas', async ({ page }) => {
    await ensureWorkspace(WS, 'StarNest');
    await seedSample(WS, PROJECT);
    await waitForSnapshots(WS, PROJECT);
    await page.goto(`/${WS}`);
    const target = card(page, 'Học lái ô tô');
    await expect(target).toBeVisible();
    await expect(target.getByText('Android')).toBeVisible();
    await expect(target.getByText('9 màn')).toBeVisible();
    await expect(target.getByLabel('1 góp ý đang mở')).toBeVisible();
    // Từ mốc 3 bộ kiểm có luật thật: sample-project có lỗi Chặn chưa miễn trừ, card hiện số đó (số cụ thể phụ thuộc font của máy).
    await expect(target.getByLabel(/^\d+ lỗi chặn/i)).toHaveCount(1, { timeout: 60_000 });
    await expect(target.locator('.pcard__meta')).toContainText(/trước|hôm qua|vừa xong/);
    await expect(target.locator('img').first()).toBeVisible();
    expect(await target.locator('img').first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByRole('link', { name: /StarNest/ })).toContainText('1');
    await page.mouse.move(700, 600);
    await expect(page).toHaveScreenshot('e3-home.png', { mask: [page.locator('.pcard__meta')] });
    await target.click();
    await expect(page).toHaveURL(new RegExp(`/${WS}/${PROJECT}$`));
  });

  test('project lỗi đọc: card có viền lỗi, đường dẫn project.json và lỗi; các card khác vẫn dùng được', async ({ page }) => {
    await writeProjectFile(WS, 'quan-ly-kho', 'project.json', '{ "schemaVersion": 1 }');
    await page.goto(`/${WS}`);
    const broken = page.getByRole('group', { name: /Quản lý kho|quan-ly-kho/ });
    await expect(broken).toBeVisible();
    await expect(broken).toContainText('Không đọc được project.json');
    await expect(broken).toContainText('project.json');
    await page.getByRole('button', { name: 'Chép đường dẫn project.json' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${projectDir(WS, 'quan-ly-kho')}/project.json`);
    await expect(card(page, 'Học lái ô tô')).toBeVisible();
    await page.mouse.move(700, 600);
    await expect(page).toHaveScreenshot('e3-home-read-error.png', { mask: [page.locator('.pcard__meta'), page.locator('.path')] });
  });

  test('trạng thái đang tải: card xám giữ chỗ, không có spinner; trạng thái lỗi đọc danh sách có nút Thử lại', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**/api/workspaces/${WS}/projects`, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto(`/${WS}`);
    await expect(page.getByLabel('Đang tải project')).toBeVisible();
    await expect(page.locator('.pcard--loading')).toHaveCount(6);
    await expect(page.locator('.ring')).toHaveCount(0);
    await expect(page).toHaveScreenshot('e3-home-loading.png');
    release();
    await expect(card(page, 'Học lái ô tô')).toBeVisible();

    await page.unroute(`**/api/workspaces/${WS}/projects`);
    await page.route(`**/api/workspaces/${WS}/projects`, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"statusCode":500,"code":"BOOM","message":"x"}' }));
    await page.goto(`/${WS}`);
    await expect(page.getByRole('heading', { name: 'Không đọc được danh sách project' })).toBeVisible();
    await page.unroute(`**/api/workspaces/${WS}/projects`);
    await page.getByRole('button', { name: 'Thử lại' }).click();
    await expect(card(page, 'Học lái ô tô')).toBeVisible();
  });

  test('dark mode: trang chủ và bước tạo workspace theo theme tối của Studio', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`/${WS}`);
    await expect(page.locator('html')).toHaveAttribute('data-studio-theme', 'dark');
    await expect(card(page, 'Học lái ô tô')).toBeVisible();
    await page.mouse.move(700, 600);
    await expect(page).toHaveScreenshot('e3-home-dark.png', { mask: [page.locator('.pcard__meta'), page.locator('.path')] });
  });
});

test.describe('E3-S2: hộp thoại Project mới, menu chuột phải', () => {
  test('hộp thoại: slug tự sinh từ tên (bỏ dấu) và sửa được; slug trùng báo lỗi; Esc đóng', async ({ page }) => {
    await page.goto(`/${WS}`);
    await page.getByRole('button', { name: 'Project mới' }).click();
    const dialog = page.getByRole('dialog', { name: 'Project mới' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Tên project')).toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Tạo project' })).toBeDisabled();
    await dialog.getByLabel('Tên project').fill('Học lái ô tô');
    await expect(dialog.getByLabel('Slug', { exact: true })).toHaveValue('hoc-lai-o-to');
    await expect(dialog.getByText(`~/DesignStudio/workspaces/${WS}/projects/hoc-lai-o-to`)).toBeVisible();
    await expect(page).toHaveScreenshot('e3-new-project.png');
    // Slug trùng với project có sẵn: lỗi, hộp thoại giữ nguyên.
    await dialog.getByRole('button', { name: 'Tạo project' }).click();
    await expect(dialog.getByText('Slug đã có trong workspace này')).toBeVisible();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('chọn nền tảng đổi danh sách thiết bị mặc định (Android 2, iOS 3, Cả hai 5)', async ({ page }) => {
    await page.goto(`/${WS}`);
    await page.getByRole('button', { name: 'Project mới' }).click();
    const dialog = page.getByRole('dialog', { name: 'Project mới' });
    await dialog.getByRole('radio', { name: 'iOS' }).click();
    await expect(dialog.getByLabel('Thiết bị mặc định').locator('option')).toHaveCount(3);
    await dialog.getByRole('radiogroup', { name: 'Nền tảng' }).getByRole('radio', { name: 'Cả hai' }).click();
    await expect(dialog.getByLabel('Thiết bị mặc định').locator('option')).toHaveCount(5);
    await dialog.getByRole('radio', { name: 'Android' }).click();
    await expect(dialog.getByLabel('Thiết bị mặc định').locator('option')).toHaveCount(2);
    await expect(dialog.getByText('412 × 915')).toBeVisible();
  });

  test('tạo project: có thư mục đúng hợp đồng và mở thẳng canvas trống có hướng dẫn và nút chép câu lệnh', async ({ page }) => {
    await page.goto(`/${WS}`);
    await page.getByRole('button', { name: 'Project mới' }).click();
    const dialog = page.getByRole('dialog', { name: 'Project mới' });
    await dialog.getByLabel('Tên project').fill('Sổ tay giao thông');
    await dialog.getByRole('radio', { name: 'Tối' }).click();
    await dialog.getByRole('button', { name: 'Tạo project' }).click();
    await expect(page).toHaveURL(new RegExp(`/${WS}/so-tay-giao-thong`));
    await expect(page.getByRole('heading', { name: 'Project chưa có màn nào' })).toBeVisible();
    const command = 'claude "Thiết kế màn đầu tiên cho Sổ tay giao thông theo brief.md"';
    await expect(page.getByText(command)).toBeVisible();
    await page.getByRole('button', { name: 'Chép', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Đã chép' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(command);

    const dir = projectDir(WS, 'so-tay-giao-thong');
    const project = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8')) as { themes: string[]; slug: string; platforms: string[]; contentLanguage: string };
    expect(project).toMatchObject({ slug: 'so-tay-giao-thong', themes: ['dark'], platforms: ['android'], contentLanguage: 'vi' });
    for (const file of ['system/base.css', 'system/tokens.css', 'tokens/tokens.resolver.json', 'tokens/themes/dark.tokens.json', '.gitignore']) {
      await expect(readFile(join(dir, file), 'utf8')).resolves.toBeTruthy();
    }
  });

  test('menu chuột phải: Mở, Đổi tên, Chọn ảnh bìa, Chép đường dẫn, Lưu trữ', async ({ page }) => {
    await page.goto(`/${WS}`);
    await card(page, 'Học lái ô tô').click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Thao tác với project' });
    await expect(menu.getByRole('menuitem')).toHaveText(['Mở', 'Đổi tên', 'Chọn ảnh bìa', 'Chép đường dẫn', 'Lưu trữ']);
    await expect(page).toHaveScreenshot('e3-context-menu.png', { mask: [page.locator('.pcard__meta')] });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await card(page, 'Học lái ô tô').click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Mở' }).click();
    await expect(page).toHaveURL(new RegExp(`/${WS}/${PROJECT}$`));
  });

  test('đổi tên: chỉ đổi tên hiển thị, slug và thư mục giữ nguyên', async ({ page }) => {
    await page.goto(`/${WS}`);
    await card(page, 'Học lái ô tô').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Đổi tên' }).click();
    const dialog = page.getByRole('dialog', { name: 'Đổi tên project' });
    await dialog.getByLabel('Tên project').fill('Học lái xe');
    await dialog.getByRole('button', { name: 'Lưu' }).click();
    await expect(card(page, 'Học lái xe')).toBeVisible();
    const project = JSON.parse(await readFile(join(projectDir(WS, PROJECT), 'project.json'), 'utf8')) as { name: string; slug: string };
    expect(project).toMatchObject({ name: 'Học lái xe', slug: PROJECT });
    // Trả lại tên cũ để các test sau dùng tên quen thuộc.
    await request('PATCH', `/api/projects/${WS}/${PROJECT}`, { name: 'Học lái ô tô' });
    await expect(card(page, 'Học lái ô tô')).toBeVisible();
  });

  test('chọn ảnh bìa: ghi coverFrame vào project.json và bỏ được', async ({ page }) => {
    await page.goto(`/${WS}`);
    await card(page, 'Học lái ô tô').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Chọn ảnh bìa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chọn ảnh bìa' });
    await dialog.getByRole('button', { name: /S05/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(async () => (JSON.parse(await readFile(join(projectDir(WS, PROJECT), 'project.json'), 'utf8')) as { coverFrame?: string }).coverFrame)
      .toBe('S05');
    await expect(card(page, 'Học lái ô tô').locator('.pcard__shot img').first()).toHaveAttribute('src', /\/S05\//);
    await request('PATCH', `/api/projects/${WS}/${PROJECT}`, { coverFrame: null });
  });
});

test.describe('E3-S3: lọc, sắp xếp, lưu trữ, project tạo từ ngoài tự hiện', () => {
  test('project tạo bằng CLI (không qua giao diện) tự hiện thành card khi có WS project.created, không cần tải lại', async ({ page }) => {
    await page.goto(`/${WS}`);
    await expect(card(page, 'Học lái ô tô')).toBeVisible();
    const started = Date.now();
    await cli(['project', 'create', `${WS}/an-toan-gia-dinh`, '--name', 'An toàn gia đình']);
    await expect(card(page, 'An toàn gia đình')).toBeVisible({ timeout: 5000 });
    expect(Date.now() - started).toBeLessThan(5000);
    // Số project của workspace ở sidebar cũng cập nhật.
    await expect(page.getByRole('link', { name: /StarNest/ })).toContainText(/\d/);
  });

  test('sắp xếp: mặc định theo sửa gần đây; chọn Tên A đến Z đổi thứ tự', async ({ page }) => {
    await page.goto(`/${WS}`);
    const names = () => page.locator('.pcard:not(.pcard--error) .pcard__name').allInnerTexts();
    await expect.poll(names).toContain('An toàn gia đình');
    const recent = await names();
    // Project vừa tạo có updatedAt mới nhất nên đứng đầu.
    expect(recent[0]).toBe('An toàn gia đình');
    await page.getByRole('button', { name: 'Sắp xếp' }).click();
    await page.getByRole('menuitemradio', { name: 'Tên A đến Z' }).click();
    const sorted = await names();
    expect(sorted).toEqual([...sorted].sort((a, b) => a.localeCompare(b, 'vi')));
    await page.getByRole('button', { name: 'Sắp xếp' }).click();
    await expect(page.getByRole('menuitemradio', { name: 'Tên A đến Z' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemradio', { name: 'Số màn' }).click();
    expect((await names())[0]).toBe('Học lái ô tô');
  });

  test('lưu trữ chỉ đổi status, không xoá file; card sang bộ lọc "Đã lưu trữ" và khôi phục được', async ({ page }) => {
    await page.goto(`/${WS}`);
    const target = card(page, 'An toàn gia đình');
    await target.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Lưu trữ' }).click();
    await expect(target).toHaveCount(0);
    const dir = projectDir(WS, 'an-toan-gia-dinh');
    const archived = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8')) as { status: string };
    expect(archived.status).toBe('archived');
    await expect(readFile(join(dir, 'system/tokens.css'), 'utf8')).resolves.toBeTruthy();

    await page.getByRole('radio', { name: 'Đã lưu trữ' }).click();
    await expect(target).toBeVisible();
    await expect(card(page, 'Học lái ô tô')).toHaveCount(0);
    await target.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Khôi phục' }).click();
    await expect(page.getByRole('heading', { name: 'Chưa có project nào được lưu trữ' })).toBeVisible();
    await page.getByRole('radio', { name: 'Đang làm' }).click();
    await expect(target).toBeVisible();
  });

  test('đổi workspace ở sidebar đổi lưới project', async ({ page }) => {
    await page.goto(`/${WS}`);
    await page.getByRole('link', { name: /Việc cá nhân/ }).click();
    await expect(page).toHaveURL(/\/viec-ca-nhan$/);
    await expect(page.getByRole('heading', { name: 'Chưa có project nào' })).toBeVisible();
    await page.getByRole('link', { name: /StarNest/ }).click();
    await expect(card(page, 'Học lái ô tô')).toBeVisible();
  });
});
