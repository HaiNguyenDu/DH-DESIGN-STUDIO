import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WS } from './support/env.js';
import { canvasUrl, frameCenter, frameSlot, rectOf, settle, worldTransform, zoomPercent } from './support/canvas.js';
import { AGENT, centreOfLocator, commentFiles, frameVersion, nodeRect, pinOf, readComment, seedId, seedSampleWithout, writeAtomic, writeComment, type Seed } from './support/comments.js';
import { quietServer } from './support/checks.js';
import { clickNode, cssRect, nodeIn, setMode } from './support/live.js';
import { ensureWorkspace, projectDir, seedSample, waitForSnapshots } from './support/studio.js';

// US-30 đến US-33: tạo góp ý, ghim theo phần tử, thread, panel Góp ý, Chép cho agent. Chạy ở chromium và webkit.
const FIXED_NOW = new Date('2026-10-29T12:00:00+07:00');
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
});

const composer = (page: Page, node: string) => page.getByRole('dialog', { name: `Góp ý mới cho ${node}` });
const thread = (page: Page) => page.getByRole('dialog', { name: /^Góp ý \d+,/ });
const commentTab = (page: Page) => page.getByRole('tab', { name: /Góp ý/ });
const allFilter = (page: Page) => page.getByRole('radio', { name: /^Tất cả/ });
const readAll = async (project: string) => Promise.all((await commentFiles(project)).map((name) => readComment(project, name.replace(/\.json$/, ''))));

/** Điểm trên màn hình ứng với một điểm trong frame (CSS px của frame), dùng cho ghim ở mức ảnh khi không có iframe. */
async function screenPoint(page: Page, frame: string, point: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const slot = await rectOf(frameSlot(page, frame));
  const scale = slot.width / (await frameSlot(page, frame).evaluate((element) => (element as HTMLElement).offsetWidth));
  return { x: slot.x + point.x * scale, y: slot.y + point.y * scale };
}

async function newCommentFiles(project: string, before: string[]): Promise<string[]> {
  return (await commentFiles(project)).filter((name) => !before.includes(name));
}

// ------------------------------------------------------------------------------------------------------------------
// Mỗi trình duyệt có project riêng (chung một STUDIO_HOME): test sửa file và ghi comment nên không dùng lại được giữa hai lượt chạy.
const named = (base: string, browserName: string) => (browserName === 'chromium' ? base : `${base}-wk`);
let A = 'gop-y';

test.describe('US-30: tạo góp ý', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ browserName }) => {
    A = named('gop-y', browserName);
    test.setTimeout(150_000);
    await ensureWorkspace(WS, 'StarNest');
    await seedSample(WS, A).catch(() => undefined);
    await waitForSnapshots(WS, A);
    // Server còn kiểm nền project vừa nạp (mọi frame × 2 theme), và còn nạp comment nếu hook vừa ghi: đợi rảnh rồi mới chạy test.
    await quietServer(3000, 45_000);
  });

  test('bấm C rồi bấm S07.next: mở ô soạn tại chỗ; ⇧Enter xuống dòng, Enter gửi; file comments/<ulid>.json đúng CommentSchema', async ({ page }) => {
    const before = await commentFiles(A);
    await page.goto(canvasUrl(`z=1&cx=${(await frameCenter('S07', A)).x}&cy=${(await frameCenter('S07', A)).y}`, WS, A));
    await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCSS('opacity', '1');
    await expect(frameSlot(page, 'S07').locator('img')).toHaveCount(0);
    await settle(page);
    await page.keyboard.press('c');
    await expect(page.getByRole('radio', { name: /Góp ý/ })).toBeChecked();
    await clickNode(page, 'S07', 'S07.next');
    const box = composer(page, 'S07.next');
    await expect(box).toBeVisible();
    const field = box.getByRole('textbox', { name: 'Nội dung góp ý' });
    await expect(field).toBeFocused();
    await field.pressSequentially('Dòng một');
    await page.keyboard.press('Shift+Enter');
    await field.pressSequentially('Dòng hai');
    await expect(field).toHaveValue('Dòng một\nDòng hai');
    await expect(box).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(box).toHaveCount(0);

    await expect.poll(async () => (await newCommentFiles(A, before)).length).toBe(1);
    const [name] = await newCommentFiles(A, before);
    const id = (name as string).replace(/\.json$/, '');
    expect(id).toMatch(ULID);
    const file = await readComment(A, id);
    const rect = await nodeRect(A, 'S07', 'S07.next');
    expect(file).toMatchObject({ schemaVersion: 1, id, project: `${WS}/${A}`, frame: 'S07', frameVersion: await frameVersion(A, 'S07'), status: 'open' });
    expect(file.anchor.node).toBe('S07.next');
    expect(file.anchor.textQuote).toBe('Câu tiếp');
    expect(file.anchor.offset.x).toBeGreaterThanOrEqual(0);
    expect(file.anchor.offset.x).toBeLessThanOrEqual(1);
    expect(file.anchor.offset.y).toBeGreaterThanOrEqual(0);
    expect(file.anchor.offset.y).toBeLessThanOrEqual(1);
    // framePoint nằm trong hộp của phần tử và khớp offset.
    expect(Math.abs(file.anchor.framePoint.x - (rect.x + file.anchor.offset.x * rect.width))).toBeLessThanOrEqual(1.5);
    expect(Math.abs(file.anchor.framePoint.y - (rect.y + file.anchor.offset.y * rect.height))).toBeLessThanOrEqual(1.5);
    expect(file.createdBy.kind).toBe('human');
    expect(file.createdBy.name.length).toBeGreaterThan(0);
    expect(file.messages).toHaveLength(1);
    expect(file.messages[0]).toMatchObject({ author: { kind: 'human' }, body: 'Dòng một\nDòng hai' });
    expect(file.messages[0].id).toMatch(ULID);
    await expect(pinOf(page, id)).toBeVisible();
  });

  test('Esc huỷ ô soạn: không tạo file', async ({ page }) => {
    await page.goto(canvasUrl(`z=1&cx=${(await frameCenter('S07', A)).x}&cy=${(await frameCenter('S07', A)).y}`, WS, A));
    await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCSS('opacity', '1');
    await settle(page);
    const before = await commentFiles(A);
    await setMode(page, 'comment');
    await clickNode(page, 'S07', 'S07.optionB');
    const box = composer(page, 'S07.optionB');
    await box.getByRole('textbox').pressSequentially('Sẽ huỷ');
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(page.getByTestId('draft-pin')).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await commentFiles(A)).toEqual(before);
    // Esc lần nữa: về chế độ Xem.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('radio', { name: /Xem/ })).toBeChecked();
  });

  for (const failure of ['500', 'abort'] as const) {
    test(`US-30: gửi lỗi (${failure}): ô soạn giữ nội dung, hiện lỗi và Thử lại; Thử lại khi mạng về thì đúng một file`, async ({ page }) => {
      await page.goto(canvasUrl(`z=1&cx=${(await frameCenter('S07', A)).x}&cy=${(await frameCenter('S07', A)).y}`, WS, A));
      await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCSS('opacity', '1');
      await settle(page);
      const before = await commentFiles(A);
      let broken = true;
      await page.route('**/api/projects/**/comments', async (route) => {
        if (route.request().method() !== 'POST' || !broken) return route.fallback();
        if (failure === '500') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
        return route.abort('failed');
      });
      await setMode(page, 'comment');
      // Mỗi biến thể ghim vào một phần tử riêng để ghim của biến thể trước không che chỗ bấm.
      const node = failure === '500' ? 'S07.optionC' : 'S07.question';
      await clickNode(page, 'S07', node);
      const box = composer(page, node);
      const field = box.getByRole('textbox');
      await field.pressSequentially('Nội dung phải còn nguyên');
      await page.keyboard.press('Enter');
      const error = box.getByRole('alert');
      await expect(error).toContainText('Chưa gửi được');
      await expect(field).toHaveValue('Nội dung phải còn nguyên');
      await expect(box.getByRole('button', { name: 'Thử lại' })).toBeVisible();
      expect(await commentFiles(A)).toEqual(before);

      // C5 của d2: vòng focus 2 px chỉ ôm ô nhập; dòng lỗi nằm ngoài ô nhập.
      await field.focus();
      await expect(box.locator('.field__control')).toHaveCSS('outline-width', '2px');
      expect(await error.evaluate((element) => element.closest('.field__control') !== null)).toBe(false);
      const ring = await rectOf(box.locator('.field__control'));
      const line = await rectOf(error);
      expect(line.y).toBeGreaterThanOrEqual(ring.y + ring.height - 1);

      broken = false;
      await box.getByRole('button', { name: 'Thử lại' }).click();
      await expect(box).toHaveCount(0);
      await expect.poll(async () => (await newCommentFiles(A, before)).length).toBe(1);
      await page.waitForTimeout(500);
      expect((await newCommentFiles(A, before)).length).toBe(1);
      const [name] = await newCommentFiles(A, before);
      expect((await readComment(A, (name as string).replace(/\.json$/, ''))).messages[0].body).toBe('Nội dung phải còn nguyên');
    });
  }
});

// ------------------------------------------------------------------------------------------------------------------
test.describe('US-31: ghim và popover thread', () => {
  test.describe.configure({ mode: 'serial' });
  const ids: Record<string, string> = {};

  test.beforeAll(async ({ browserName }) => {
    A = named('gop-y', browserName);
    test.setTimeout(60_000);
    await ensureWorkspace(WS, 'StarNest');
    await seedSample(WS, A).catch(() => undefined);
    await waitForSnapshots(WS, A);
    const at = (minute: number) => `2026-10-29T11:${String(minute).padStart(2, '0')}:00+07:00`;
    ids['open'] = await writeComment(A, { n: 101, frame: 'S03', node: 'S03', offset: { x: 0.25, y: 0.2 }, createdAt: at(10), body: 'Ghim mở số một' });
    ids['wontfix'] = await writeComment(A, { n: 102, frame: 'S03', node: 'S03', offset: { x: 0.75, y: 0.2 }, createdAt: at(20), status: 'wontfix', body: 'Đề nghị đổi màu', replies: [{ by: AGENT, body: 'Giữ nguyên theo brief', at: at(30) }] });
    ids['fixed'] = await writeComment(A, { n: 103, frame: 'S03', node: 'S03', offset: { x: 0.25, y: 0.5 }, createdAt: at(40), status: 'fixed', body: 'Chữ hơi nhỏ', replies: [{ by: AGENT, body: 'Đã tăng cỡ chữ', at: at(50) }] });
    ids['closed'] = await writeComment(A, { n: 104, frame: 'S03', node: 'S03', offset: { x: 0.75, y: 0.5 }, createdAt: at(55), status: 'closed', body: 'Đã xong từ trước' });
    await quietServer(3000, 45_000);
  });

  const openFrame = async (page: Page) => {
    await page.goto(canvasUrl(`z=0.8&cx=${(await frameCenter('S03', A)).x}&cy=${(await frameCenter('S03', A)).y}`, WS, A));
    await expect(frameSlot(page, 'S03').locator('iframe')).toHaveCSS('opacity', '1');
    await settle(page);
  };

  test('US-31: ghim tròn 24 px giữ cỡ ở mọi zoom, đánh số theo createdAt, ghim Đã đóng ẩn mặc định và hiện ở bộ lọc Tất cả', async ({ page }) => {
    await openFrame(page);
    for (const key of ['open', 'wontfix', 'fixed'] as const) await expect(pinOf(page, ids[key] as string)).toBeVisible();
    await expect(pinOf(page, ids['closed'] as string)).toHaveCount(0);
    // Số theo thứ tự createdAt trong frame: open (11:10) < wontfix (11:20) < fixed (11:40).
    const numbers = await Promise.all(['open', 'wontfix', 'fixed'].map(async (key) => Number.parseInt((await pinOf(page, ids[key] as string).innerText()).trim(), 10)));
    expect(numbers[0]).toBeLessThan(numbers[1] as number);
    expect(numbers[1]).toBeLessThan(numbers[2] as number);
    for (const z of [0.5, 0.8, 1.5]) {
      await page.goto(canvasUrl(`z=${z}&cx=${(await frameCenter('S03', A)).x}&cy=${(await frameCenter('S03', A)).y}`, WS, A));
      await settle(page);
      const box = await rectOf(pinOf(page, ids['open'] as string));
      expect(box.width).toBeCloseTo(24, 0);
      expect(box.height).toBeCloseTo(24, 0);
    }
    await commentTab(page).click();
    await allFilter(page).click();
    await expect(pinOf(page, ids['closed'] as string)).toBeVisible();
    await expect(pinOf(page, ids['closed'] as string)).toHaveAttribute('data-status', 'closed');
    // Nhãn frame hiện số góp ý mở (S03 có 1 mở).
    await expect(page.locator('.flabel[data-label="S03"] [data-testid="frame-comments"]')).toHaveAccessibleName('1 góp ý mở');
  });

  test('popover Mở: người viết, thời gian tương đối kèm tooltip đầy đủ, nút Trả lời, Đóng, Không sửa; Esc đóng và trả focus về ghim', async ({ page }) => {
    await openFrame(page);
    const pin = pinOf(page, ids['open'] as string);
    await pin.click();
    const box = thread(page);
    await expect(box).toBeVisible();
    await expect(box.getByText('Ghim mở số một')).toBeVisible();
    await expect(box.getByText('Hải', { exact: true })).toBeVisible();
    await expect(box.locator('.badge-agent')).toHaveCount(0);
    const time = box.locator('time').first();
    await expect(time).toHaveAttribute('datetime', '2026-10-29T11:10:00+07:00');
    await time.hover();
    await expect(page.getByRole('tooltip').filter({ hasText: /2026|29/ })).toBeVisible();
    for (const name of ['Trả lời', 'Đóng', 'Không sửa']) await expect(box.getByRole('button', { name, exact: true })).toBeVisible();
    for (const name of ['Mở lại', 'Xác nhận đóng']) await expect(box.getByRole('button', { name })).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(pin).toBeFocused();
  });

  test('popover bẫy focus: Tab và ⇧Tab quay vòng trong popover', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Safari mặc định chỉ cho Tab nhảy qua ô nhập, bỏ qua nút (cài đặt "Nhấn Tab để làm nổi từng mục"), nên Tab ra khỏi ô nhập là rời popover; chỉ kiểm vòng Tab ở Chromium');
    await openFrame(page);
    await pinOf(page, ids['open'] as string).click();
    const box = thread(page);
    await expect(box).toBeVisible();
    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), key).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
  });

  test('popover Đã sửa có huy hiệu Agent, nút Xác nhận đóng và Mở lại; Xác nhận đóng đóng thread', async ({ page }) => {
    await openFrame(page);
    await pinOf(page, ids['fixed'] as string).click();
    const box = thread(page);
    await expect(box.locator('.msg').filter({ hasText: 'designer-theory' }).locator('.badge-agent')).toHaveText('Agent');
    await expect(box.locator('.msg').filter({ hasText: 'Hải' }).locator('.badge-agent')).toHaveCount(0);
    await expect(box.getByRole('button', { name: 'Xác nhận đóng' })).toBeVisible();
    await expect(box.getByRole('button', { name: 'Mở lại' })).toBeVisible();
    await expect(box.getByRole('button', { name: 'Trả lời', exact: true })).toHaveCount(0);
    await box.getByRole('button', { name: 'Xác nhận đóng' }).click();
    await expect.poll(async () => (await readComment(A, ids['fixed'] as string)).status).toBe('closed');
    await expect(box.getByRole('button', { name: 'Mở lại' })).toBeVisible();
    await expect(box.getByRole('button', { name: 'Xác nhận đóng' })).toHaveCount(0);
    await box.getByRole('button', { name: 'Mở lại' }).click();
    await expect.poll(async () => (await readComment(A, ids['fixed'] as string)).status).toBe('open');
  });

  test('popover Không sửa: hiện lý do, nút Xác nhận đóng và Mở lại; Mở lại đưa về Mở', async ({ page }) => {
    await openFrame(page);
    await pinOf(page, ids['wontfix'] as string).click();
    const box = thread(page);
    await expect(box.getByText('Giữ nguyên theo brief')).toBeVisible();
    await expect(box.getByText('Lý do')).toBeVisible();
    await expect(box.getByRole('button', { name: 'Xác nhận đóng' })).toBeVisible();
    await box.getByRole('button', { name: 'Mở lại' }).click();
    await expect.poll(async () => (await readComment(A, ids['wontfix'] as string)).status).toBe('open');
    await expect(box.getByRole('button', { name: 'Không sửa' })).toBeVisible();
  });

  test('popover Đã đóng: chỉ có nút Mở lại', async ({ page }) => {
    await openFrame(page);
    await commentTab(page).click();
    await allFilter(page).click();
    await pinOf(page, ids['closed'] as string).click();
    const box = thread(page);
    await expect(box.getByRole('button', { name: 'Mở lại' })).toBeVisible();
    for (const name of ['Xác nhận đóng', 'Không sửa', 'Đóng']) await expect(box.getByRole('button', { name, exact: true })).toHaveCount(0);
  });

  test('Trả lời gửi tin vào file; Không sửa cần lý do trong ô trả lời', async ({ page }) => {
    await openFrame(page);
    await pinOf(page, ids['open'] as string).click();
    const box = thread(page);
    await box.getByRole('button', { name: 'Không sửa', exact: true }).click();
    await expect(box.getByRole('alert')).toContainText('Nhập lý do');
    await box.getByRole('textbox').pressSequentially('Câu trả lời của tôi');
    await page.keyboard.press('Enter');
    await expect(box.getByText('Câu trả lời của tôi')).toBeVisible();
    await expect.poll(async () => (await readComment(A, ids['open'] as string)).messages.length).toBe(2);
    expect((await readComment(A, ids['open'] as string)).messages[1]).toMatchObject({ body: 'Câu trả lời của tôi', author: { kind: 'human' } });
    // Tin có thể hiện qua WS trước khi request gửi trả về; ô trả lời chỉ được xoá lúc đó, gõ trước thì mất chữ.
    await expect(box.getByRole('textbox')).toHaveValue('');
    await box.getByRole('textbox').pressSequentially('Không cần sửa vì đúng brief');
    await box.getByRole('button', { name: 'Không sửa', exact: true }).click();
    await expect.poll(async () => (await readComment(A, ids['open'] as string)).status).toBe('wontfix');
    expect((await readComment(A, ids['open'] as string)).messages.at(-1).body).toBe('Không cần sửa vì đúng brief');
  });

  test('US-30: cập nhật không tải lại: agent ghi thêm một message, popover hiện trong ≤ 2 s kèm huy hiệu Agent; thêm file comment thì có ghim mới', async ({ page }) => {
    const target = await writeComment(A, { n: 105, frame: 'S03', node: 'S03', offset: { x: 0.5, y: 0.8 }, createdAt: '2026-10-29T11:58:00+07:00', body: 'Thread đang xem' });
    await openFrame(page);
    await pinOf(page, target).click();
    const box = thread(page);
    await expect(box.getByText('Thread đang xem')).toBeVisible();
    await page.evaluate(() => ((window as unknown as { __kept: string }).__kept = 'còn'));

    const file = await readComment(A, target);
    file.messages.push({ id: seedId(9000), author: AGENT, body: 'Agent ghi thẳng vào file', at: '2026-10-29T11:59:00+07:00' });
    const started = Date.now();
    await writeAtomic(A, target, file);
    await expect(box.getByText('Agent ghi thẳng vào file')).toBeVisible({ timeout: 2000 });
    expect(Date.now() - started).toBeLessThanOrEqual(2500);
    await expect(box.locator('.msg').filter({ hasText: 'Agent ghi thẳng vào file' }).locator('.badge-agent')).toHaveText('Agent');
    expect(await page.evaluate(() => (window as unknown as { __kept?: string }).__kept)).toBe('còn');

    const added = await writeComment(A, { n: 106, frame: 'S03', node: 'S03', offset: { x: 0.9, y: 0.9 }, createdAt: '2026-10-29T11:59:30+07:00', body: 'Ghim mới do agent thêm', by: AGENT });
    await expect(pinOf(page, added)).toBeVisible({ timeout: 2500 });
    expect(await page.evaluate(() => (window as unknown as { __kept?: string }).__kept)).toBe('còn');
  });
});

// ------------------------------------------------------------------------------------------------------------------
let B = 'gop-y-doi';

test.describe('US-30, US-33: ghim đi theo phần tử và phần tử đã đổi', () => {
  test.describe.configure({ mode: 'serial' });
  let id = '';
  const offset = { x: 0.62, y: 0.4 };

  const htmlPath = () => join(projectDir(WS, B), 'screens/S07/index.html');
  const open = async (page: Page, zoom: number) => {
    await page.goto(canvasUrl(`z=${zoom}&cx=${(await frameCenter('S07', B)).x}&cy=${(await frameCenter('S07', B)).y}`, WS, B));
    await expect(frameSlot(page, 'S07')).toBeVisible();
    await settle(page);
  };
  const pinDistanceToNode = async (page: Page) => {
    const rect = await cssRect2(page);
    const iframe = await rectOf(frameSlot(page, 'S07').locator('iframe'));
    const scale = iframe.width / 412;
    const expected = { x: iframe.x + (rect.x + offset.x * rect.width) * scale, y: iframe.y + (rect.y + offset.y * rect.height) * scale };
    const actual = await centreOfLocator(pinOf(page, id));
    return Math.hypot(actual.x - expected.x, actual.y - expected.y);
  };
  const cssRect2 = (page: Page) => cssRect(page, 'S07', 'S07.next');

  test.beforeAll(async ({ browserName }) => {
    B = named('gop-y-doi', browserName);
    test.setTimeout(150_000);
    await ensureWorkspace(WS, 'StarNest');
    await seedSample(WS, B).catch(() => undefined);
    await waitForSnapshots(WS, B);
    id = await writeComment(B, { n: 201, frame: 'S07', node: 'S07.next', offset, textQuote: 'Câu tiếp', createdAt: '2026-10-29T11:00:00+07:00', body: 'Nút này nên rõ hơn' });
    await quietServer(3000, 45_000);
  });

  test('sửa HTML để S07.next dịch chỗ: ghim ở iframe nằm cách điểm rect × offset ≤ 2 px, không có nhãn Phần tử đã đổi', async ({ page }) => {
    await open(page, 1);
    await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCSS('opacity', '1');
    await expect(pinOf(page, id)).toBeVisible();
    const before = await cssRect2(page);
    expect(await pinDistanceToNode(page)).toBeLessThanOrEqual(2);
    await page.evaluate(() => ((window as unknown as { __kept: number }).__kept = 1));

    // Chèn khối cao 120 px vào footer, ngay sau nút: nút bị đẩy lên khỏi chỗ cũ.
    const html = await readFile(htmlPath(), 'utf8');
    const edited = html.replace('</footer>', '<div data-spacer style="height:120px;flex:none"></div></footer>');
    expect(edited).not.toBe(html);
    await writeFile(htmlPath(), edited);
    await expect.poll(async () => Math.abs((await cssRect2(page)).y - before.y), { timeout: 10_000 }).toBeGreaterThan(20);
    await expect.poll(() => pinDistanceToNode(page), { timeout: 5000 }).toBeLessThanOrEqual(2);
    await expect(page.getByTestId('pin-changed')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(1);
  });

  test('ở mức ảnh (sau khi có ảnh và bản đồ node mới) ghim vẫn cách điểm rect × offset ≤ 2 px màn hình', async ({ page }) => {
    await open(page, 1);
    await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCSS('opacity', '1');
    const rect = await cssRect2(page);
    const version = await frameVersion(B, 'S07');
    await nodeRect(B, 'S07', 'S07.next'); // chờ bản đồ node của phiên bản mới
    await page.keyboard.press('Shift+Digit1');
    await expect(frameSlot(page, 'S07').locator('img')).toBeVisible();
    await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCount(0);
    await settle(page);
    const expected = await screenPoint(page, 'S07', { x: rect.x + offset.x * rect.width, y: rect.y + offset.y * rect.height });
    await expect.poll(async () => {
      const actual = await centreOfLocator(pinOf(page, id));
      return Math.hypot(actual.x - expected.x, actual.y - expected.y);
    }, { timeout: 15_000, message: `phiên bản ${version}` }).toBeLessThanOrEqual(2);
    await expect(page.getByTestId('pin-changed')).toHaveCount(0);
  });

  test('US-33: xoá phần tử đang được neo (cùng chữ của nó): ghim về framePoint, có nhãn Phần tử đã đổi; hàng thread ghi mã màn và tên, ô data-node trống, node cũ gạch ngang', async ({ page, browserName }) => {
    const file = await readComment(B, id);
    const html = await readFile(htmlPath(), 'utf8');
    await writeFile(htmlPath(), html.replace(/<button class="c-button[^>]*data-node="S07\.next"[^>]*>[^<]*<\/button>/, ''));
    await open(page, 1);
    await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCSS('opacity', '1');
    await expect(nodeIn(page, 'S07', 'S07.next')).toHaveCount(0);
    await expect(pinOf(page, id).locator('xpath=following-sibling::*[1]')).toHaveText('Phần tử đã đổi');
    const iframe = await rectOf(frameSlot(page, 'S07').locator('iframe'));
    const scale = iframe.width / 412;
    const expected = { x: iframe.x + file.anchor.framePoint.x * scale, y: iframe.y + file.anchor.framePoint.y * scale };
    const actual = await centreOfLocator(pinOf(page, id));
    expect(Math.hypot(actual.x - expected.x, actual.y - expected.y)).toBeLessThanOrEqual(2);

    await commentTab(page).click();
    const row = page.locator(`[data-thread="${id}"]`);
    const title = (await page.locator('.flabel[data-label="S07"] .fnode__name').innerText()).trim();
    await expect(row.getByTestId('thread-frame')).toHaveText(`S07 · ${title}`);
    await expect(row.getByTestId('thread-frame')).not.toHaveClass(/mono/);
    await expect(row.getByTestId('thread-node')).toHaveText('');
    await expect(row.getByTestId('thread-changed')).toContainText('Phần tử đã đổi');
    await expect(row.getByTestId('thread-changed').locator('.anchor-old')).toHaveText('S07.next');
    await expect(row.getByTestId('thread-changed').locator('.anchor-old')).toHaveCSS('text-decoration-line', 'line-through');
    await pinOf(page, id).click();
    await expect(page.getByTestId('anchor-old')).toHaveText('S07.next');
    if (browserName === 'chromium') {
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot('comment-anchor-changed-light.png');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.mouse.move(9, 9);
      await expect(page).toHaveScreenshot('comment-anchor-changed-dark.png');
    }
  });
});

// ------------------------------------------------------------------------------------------------------------------
let D = 'gop-y-panel';

test.describe('US-32: panel Góp ý và Chép cho agent', () => {
  test.describe.configure({ mode: 'serial' });
  const at = (hour: number, minute: number) => `2026-10-29T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+07:00`;
  const seeds: Seed[] = [
    { n: 301, frame: 'S07', node: 'S07.optionB', offset: { x: 0.5, y: 0.5 }, createdAt: at(10, 30), body: 'Đáp án B nên có dấu hiệu đã chọn', replies: [{ by: AGENT, body: 'Đã ghi nhận, sẽ thêm trạng thái chọn', at: at(10, 40) }] },
    { n: 302, frame: 'S07', node: 'S07.question', offset: { x: 0.3, y: 0.5 }, textQuote: 'Khi gặp biển báo', createdAt: at(11, 5), body: 'Câu hỏi quá dài, nên rút gọn' },
    { n: 303, frame: 'S03', node: 'S03', offset: { x: 0.5, y: 0.5 }, createdAt: at(11, 20), status: 'wontfix', body: 'Đề nghị đổi nền', replies: [{ by: AGENT, body: 'Giữ nền theo brief', at: at(11, 30) }] },
    { n: 304, frame: 'S03', node: 'S03', offset: { x: 0.5, y: 0.3 }, createdAt: at(11, 40), status: 'closed', body: 'Đã xong' },
    { n: 305, frame: 'S05@sai', node: 'S05.resultText', offset: { x: 0.5, y: 0.5 }, createdAt: at(11, 50), by: AGENT, body: 'Agent thấy chữ giải thích sát mép' },
  ];

  test.beforeAll(async ({ browserName }) => {
    D = named('gop-y-panel', browserName);
    test.setTimeout(150_000);
    await ensureWorkspace(WS, 'StarNest');
    await seedSample(WS, D).catch(() => undefined);
    await waitForSnapshots(WS, D);
    for (const seed of seeds) await writeComment(D, seed);
    await quietServer(3000, 45_000);
  });

  const openCanvas = async (page: Page, query = '') => {
    await page.goto(canvasUrl(query, WS, D));
    await expect(page.locator('.frame-slot').first()).toBeVisible();
    await settle(page);
    await commentTab(page).click();
    await expect(page.getByTestId('thread-list')).toBeVisible();
  };
  const order = (page: Page) => page.locator('[data-thread]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-thread')));

  test('lọc Mở / Đã sửa / Tất cả; sắp mới nhất trước', async ({ page }) => {
    await openCanvas(page);
    const files = await readAll(D);
    const newest = (list: typeof files) => [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map((comment) => comment.id);
    const open = files.filter((comment) => comment.status === 'open');
    await expect(page.getByRole('radio', { name: /^Mở/ })).toBeChecked();
    expect(await order(page)).toEqual(newest(open));
    await allFilter(page).click();
    expect(await order(page)).toEqual(newest(files));
    await page.getByRole('radio', { name: /^Đã sửa/ }).click();
    expect(await order(page)).toEqual(newest(files.filter((comment) => comment.status === 'fixed')));
    await expect(page.locator('[data-thread]').first()).toHaveAttribute('data-status', 'fixed');
  });

  test('lọc theo frame và theo người viết; trạng thái lọc rỗng có nút Xoá lọc', async ({ page }) => {
    await openCanvas(page);
    await allFilter(page).click();
    const s03 = await page.getByLabel('Frame', { exact: true }).locator('option', { hasText: 'S03' }).first().innerText();
    await page.getByLabel('Frame', { exact: true }).selectOption({ label: s03 });
    const rows = page.locator('[data-thread]');
    await expect(rows).toHaveCount(2);
    await expect(rows.getByTestId('thread-frame').first()).toHaveText('S03');
    await page.getByLabel('Frame', { exact: true }).selectOption('');
    await page.getByLabel('Người viết', { exact: true }).selectOption({ label: 'Người viết: Agent' });
    await expect(rows).toHaveCount(1);
    await expect(rows.first().locator('.badge-agent')).toBeVisible();

    // Lọc ra rỗng: Đã sửa + người viết Agent (không có thread Đã sửa của agent).
    await page.getByRole('radio', { name: /^Đã sửa/ }).click();
    await expect(page.getByTestId('comments-filter-empty')).toContainText('Không có góp ý khớp bộ lọc');
    await page.getByRole('button', { name: 'Xoá lọc' }).click();
    await expect(page.getByTestId('comments-filter-empty')).toHaveCount(0);
    await expect(page.locator('[data-thread]').first()).toBeVisible();
  });

  test('bấm một thread: camera bay (240 ms) tới ghim, frame thành iframe, mở popover thread', async ({ page }) => {
    await openCanvas(page);
    await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCount(0);
    const target = seedId(301);
    const start = await worldTransform(page);
    await page.locator(`[data-thread="${target}"] button`).click();
    await page.waitForTimeout(120);
    const middle = await worldTransform(page);
    await page.waitForTimeout(200);
    const end = await worldTransform(page);
    expect(Math.abs(middle.x - start.x) + Math.abs(middle.y - start.y) + Math.abs(middle.scale - start.scale) * 1000).toBeGreaterThan(0);
    const spans = (['x', 'y', 'scale'] as const).map((key) => (end[key] - start[key]) / 1 || 0);
    expect(spans.some((span) => Math.abs(span) > 1)).toBe(true);
    await settle(page);
    expect(await zoomPercent(page)).toBeGreaterThanOrEqual(35);
    await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCSS('opacity', '1');
    await expect(thread(page)).toBeVisible();
    await expect(thread(page).getByText('Đáp án B nên có dấu hiệu đã chọn')).toBeVisible();
    await expect(thread(page).locator('.badge-agent')).toBeVisible();
    await expect(pinOf(page, target)).toBeVisible();
  });

  test('Chép cho agent: Markdown mọi góp ý Mở của cả project (không theo bộ lọc), nhóm theo màn, rồi hiện trạng thái đã chép', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright WebKit không cấp quyền clipboard-read; đọc clipboard chỉ kiểm ở Chromium');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openCanvas(page);
    await page.getByRole('radio', { name: /^Đã sửa/ }).click(); // bộ lọc không ảnh hưởng nội dung chép
    const files = await readAll(D);
    const open = files.filter((comment) => comment.status === 'open');
    const button = page.getByTestId('copy-for-agent');
    await expect(button).toBeEnabled();
    await button.click();
    const markdown = await page.evaluate(() => navigator.clipboard.readText());
    for (const comment of open) expect(markdown, comment.id).toContain(comment.id);
    for (const comment of files.filter((item) => item.status !== 'open')) expect(markdown, comment.id).not.toContain(comment.id);
    expect(markdown).toMatch(/^## S07 · .+$/m);
    expect(markdown).toMatch(/^## S05 · .+$/m);
    expect(markdown).not.toMatch(/^## S03 · /m);
    expect(markdown).toContain('`S07.optionB`');
    expect(markdown).toContain('`S07.question`');
    expect(markdown).toContain('Khi gặp biển báo');
    expect(markdown).toContain('Câu hỏi quá dài, nên rút gọn');
    expect(markdown).toMatch(/^[ \t]+.*designer-theory.*Đã ghi nhận/m);
    await expect(button).toContainText(`Đã chép ${open.length} góp ý mở`);
    await expect(button).toContainText('Chép cho agent', { timeout: 3000 });
  });

  test('Chép cho agent bị vô hiệu khi không có góp ý mở; trạng thái rỗng khi project chưa có góp ý', async ({ page }) => {
    const empty = 'gop-y-rong';
    await seedSampleWithout(empty, /comments/);
    await page.goto(canvasUrl('', WS, empty));
    await expect(page.locator('.frame-slot').first()).toBeVisible();
    await commentTab(page).click();
    await expect(page.getByTestId('comments-empty')).toContainText('Chưa có góp ý');
    await expect(page.getByTestId('copy-for-agent')).toBeDisabled();
    // Project có thread nhưng không còn thread mở: vẫn vô hiệu (D: lọc Đã sửa không đổi điều này, đã kiểm ở test trên).
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`ảnh chuẩn góp ý: default, composing, send-error, thread-open, thread-fixed, thread-wontfix, all, copied, theme Studio ${scheme}`, async ({ page, context, browserName }) => {
      test.skip(browserName !== 'chromium', 'Ảnh chuẩn chỉ sinh cho Chromium (phông và khử răng cưa của WebKit khác)');
      test.setTimeout(120_000);
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.emulateMedia({ colorScheme: scheme });
      const centre = await frameCenter('S07', D);
      await page.goto(canvasUrl(`z=1&cx=${centre.x}&cy=${centre.y}`, WS, D));
      await expect(frameSlot(page, 'S07').locator('iframe')).toHaveCSS('opacity', '1');
      await settle(page);
      await commentTab(page).click();
      await setMode(page, 'comment');
      await page.mouse.move(8, 8);
      await expect(pinOf(page, seedId(301))).toBeVisible();
      await expect(page).toHaveScreenshot(`comment-default-${scheme}.png`);

      await pinOf(page, seedId(301)).click();
      await expect(thread(page)).toBeVisible();
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`comment-thread-open-${scheme}.png`);
      await page.keyboard.press('Escape');

      await pinOf(page, '01JB4A7Q3V8N2M5K6R9T0XYZ4B').click();
      await expect(thread(page).getByRole('button', { name: 'Xác nhận đóng' })).toBeVisible();
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`comment-thread-fixed-${scheme}.png`);
      await page.keyboard.press('Escape');

      await clickNode(page, 'S07', 'S07.optionC');
      const box = composer(page, 'S07.optionC');
      await box.getByRole('textbox').pressSequentially('Đáp án C nên rõ ràng hơn');
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`comment-composing-${scheme}.png`);
      await page.route('**/api/projects/**/comments', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }) : route.fallback()));
      await page.keyboard.press('Enter');
      await expect(box.getByRole('alert')).toBeVisible();
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`comment-send-error-${scheme}.png`);
      await page.keyboard.press('Escape');
      await page.unroute('**/api/projects/**/comments');

      await allFilter(page).click();
      await page.getByTestId('copy-for-agent').click();
      await expect(page.getByTestId('copy-for-agent')).toContainText('Đã chép');
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`comment-all-copied-${scheme}.png`);

      const s03 = await frameCenter('S03', D);
      await page.goto(canvasUrl(`z=0.8&cx=${s03.x}&cy=${s03.y}`, WS, D));
      await expect(frameSlot(page, 'S03').locator('iframe')).toHaveCSS('opacity', '1');
      await settle(page);
      await commentTab(page).click();
      await allFilter(page).click();
      await pinOf(page, seedId(303)).click();
      await expect(thread(page).getByText('Giữ nền theo brief')).toBeVisible();
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`comment-thread-wontfix-${scheme}.png`);
    });

    test(`ảnh chuẩn góp ý: empty và filter-empty, theme Studio ${scheme}`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'Ảnh chuẩn chỉ sinh cho Chromium (phông và khử răng cưa của WebKit khác)');
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(canvasUrl('', WS, 'gop-y-rong'));
      await expect(page.locator('.frame-slot').first()).toBeVisible();
      await settle(page);
      await commentTab(page).click();
      await expect(page.getByTestId('comments-empty')).toBeVisible();
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`comment-empty-${scheme}.png`);

      await page.goto(canvasUrl('', WS, D));
      await expect(page.locator('.frame-slot').first()).toBeVisible();
      await settle(page);
      await commentTab(page).click();
      await page.getByRole('radio', { name: /^Đã sửa/ }).click();
      await page.getByLabel('Người viết', { exact: true }).selectOption({ label: 'Người viết: Agent' });
      await expect(page.getByTestId('comments-filter-empty')).toBeVisible();
      await page.mouse.move(8, 8);
      await expect(page).toHaveScreenshot(`comment-filter-empty-${scheme}.png`);
    });
  }
});
