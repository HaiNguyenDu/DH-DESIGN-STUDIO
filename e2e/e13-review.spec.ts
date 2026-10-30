import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { computeVerdict, type CompareResponse, type ReviewFrame, type ReviewScores } from '@studio/contract';
import { WS } from './support/env.js';
import { openCanvas } from './support/canvas.js';
import { cli, ensureWorkspace, projectDir, readReviewRound, request, reviewRoundDir, seedSample, waitFor, waitForSnapshots } from './support/studio.js';

// US-60 đến US-62 (E13): page Review và thẻ điểm, panel Review sống theo file, so sánh ba kiểu, trang tổng quan vòng.
// Mỗi nhóm dùng bản chép riêng của sample-project trong STUDIO_HOME của e2e, không đụng hoc-lai-o-to của các spec khác.
const FIXED_NOW = new Date('2026-10-31T12:00:00+07:00');
/** Vòng 1 nguyên như fixture: page Review, tổng quan và ảnh chuẩn. */
const REVIEWED = 'review-e13';
/** Panel Review: test sửa file reviews/round-01/frames/S07.json. */
const LIVE = 'review-e13-live';
/** Không có thư mục reviews/: trạng thái rỗng. */
const EMPTY = 'review-e13-empty';
/** Hai phiên bản S07: ảnh chốt của vòng 1 (studio review snapshot) và bản sau khi sửa index.html. */
const COMPARE = 'review-e13-compare';

/** Thứ tự và tên 8 tiêu chí theo docs/05 mục 3 (khớp mockup review-page). */
const CRITERIA: Array<{ key: keyof ReviewScores; abbr: string; label: string }> = [
  { key: 'hierarchy', abbr: 'TB', label: 'Thứ bậc' },
  { key: 'layout', abbr: 'BC', label: 'Bố cục' },
  { key: 'consistency', abbr: 'NQ', label: 'Nhất quán' },
  { key: 'antiAi', abbr: 'AI', label: 'Chống AI' },
  { key: 'specUx', abbr: 'ĐT', label: 'Đúng đặc tả' },
  { key: 'accessibility', abbr: 'TC', label: 'Tiếp cận' },
  { key: 'realism', abbr: 'CT', label: 'Chân thực' },
  { key: 'polish', abbr: 'HT', label: 'Hoàn thiện' },
];
const SEVERITY_LABEL = { blocker: 'Chặn', should: 'Nên sửa', polish: 'Gợi ý' } as const;
const ONE_DECIMAL = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

test.beforeAll(async () => {
  test.setTimeout(300_000);
  await ensureWorkspace(WS, 'StarNest');
  for (const project of [REVIEWED, LIVE]) await seedSample(WS, project);
  await seedSample(WS, EMPTY, { reviews: false });
  await seedSample(WS, COMPARE);
  for (const project of [REVIEWED, EMPTY, COMPARE]) {
    await waitForSnapshots(WS, project);
    await waitForSnapshots(WS, project, 'dark');
  }
  // Có reviews/ trên đĩa thì GET reviews thấy vòng 1 trước khi test chạy.
  for (const project of [REVIEWED, LIVE, COMPARE]) {
    await waitFor(async () => ((await request<{ rounds: unknown[] }>('GET', `/api/projects/${WS}/${project}/reviews`)).json.rounds?.length ?? 0) > 0);
  }
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(FIXED_NOW);
});

const card = (page: Page, frame: string): Locator => page.locator(`[data-review-frame="${frame}"]`);
const panel = (page: Page): Locator => page.locator('.review-panel');

/** Mở project rồi chuyển sang page `review-1` hoặc `overview-1` ở danh sách page bên trái. */
async function openReviewPage(page: Page, project: string, pageId = 'review-1'): Promise<void> {
  await openCanvas(page, '', WS, project);
  await page.locator(`[data-page="${pageId}"]`).click();
  await expect(page.locator(`[data-page="${pageId}"]`)).toHaveAttribute('aria-current', 'page');
}

/** Chờ mọi ảnh trong `scope` tải xong (ảnh chụp 1x của lưới, ảnh 2x của lớp phủ so sánh). */
async function imagesLoaded(scope: Locator): Promise<void> {
  await expect
    .poll(() => scope.locator('img').evaluateAll((images) => images.length > 0 && images.every((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0)), { timeout: 20_000 })
    .toBe(true);
}

const frameVersion = async (project: string, frame: string): Promise<string> => {
  const canvas = await request<{ pages: Array<{ frames: Array<{ id: string; version: string | null }> }> }>('GET', `/api/projects/${WS}/${project}/canvas`);
  return canvas.json.pages.flatMap((entry) => entry.frames).find((item) => item.id === frame)?.version ?? '';
};

test.describe('US-60 page review', () => {
  test('US-60 page review: page Review v1 có trong danh sách page và ô chọn page, lưới đủ màn của round.json', async ({ page }) => {
    const { round } = await readReviewRound(WS, REVIEWED);
    await openReviewPage(page, REVIEWED);
    await expect(page.locator('[data-page="review-1"]')).toContainText('Review v1');
    await expect(page.getByRole('main', { name: 'Review v1' })).toBeVisible();
    await expect(page.locator('.review-canvas__title')).toHaveText('Vòng 1');
    expect(await page.locator('[data-review-frame]').evaluateAll((items) => items.map((item) => item.getAttribute('data-review-frame')))).toEqual(round.frames);
    // Panel Layer của page Review liệt kê đúng các màn của vòng.
    expect(await page.locator('[data-frame-row]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-frame-row')))).toEqual(round.frames);
  });

  test('US-60 page review: thẻ điểm 8 ô khớp file round-01, verdict tính lại, dòng Còn mở; frame chưa có file hiện Chưa chấm', async ({ page }) => {
    const { round, frames } = await readReviewRound(WS, REVIEWED);
    await openReviewPage(page, REVIEWED);
    expect(round.frames.some((frame) => !frames.has(frame)), 'fixture phải có ít nhất một frame chưa chấm').toBe(true);
    for (const frame of round.frames) {
      const review = frames.get(frame);
      const scorecard = card(page, frame).locator('.scorecard');
      if (!review) {
        await expect(scorecard.locator('.scorecard__none')).toHaveText('Chưa chấm');
        await expect(scorecard.locator('.score')).toHaveCount(0);
        await expect(page.locator(`[data-frame-row="${frame}"]`).getByRole('img', { name: 'Chưa chấm' })).toBeVisible();
        continue;
      }
      const cells = await scorecard.locator('.score').evaluateAll((items) =>
        items.map((item) => ({ abbr: item.querySelector('.score__abbr')?.textContent, value: item.querySelector('.score__val')?.textContent, low: item.classList.contains('score--low') })),
      );
      expect(cells, frame).toEqual(CRITERIA.map(({ key, abbr }) => ({ abbr, value: String(review.scores[key]), low: review.scores[key] < 4 })));
      // Điểm dưới 4 không chỉ dựa vào màu: có icon "Dưới ngưỡng 4".
      await expect(scorecard.locator('.score--low').getByRole('img', { name: 'Dưới ngưỡng 4' })).toHaveCount(CRITERIA.filter(({ key }) => review.scores[key] < 4).length);
      const verdict = computeVerdict(review.scores, review.fixes);
      await expect(scorecard.locator('.verdict')).toHaveText(verdict);
      await expect(page.locator(`[data-frame-row="${frame}"]`).getByRole('img', { name: verdict })).toBeVisible();
      const open = (severity: ReviewFrame['fixes'][number]['severity']) => review.fixes.filter((fix) => fix.severity === severity && fix.status === 'open').length;
      if (review.fixes.some((fix) => fix.status === 'open')) {
        await expect(scorecard.locator('.sevline')).toContainText('Còn mở:');
        for (const severity of ['blocker', 'should', 'polish'] as const) {
          await expect(scorecard.getByLabel(`${SEVERITY_LABEL[severity]} ${open(severity)}`, { exact: true })).toHaveText(String(open(severity)));
        }
      } else {
        await expect(scorecard.locator('.sevline')).toHaveText('Không còn mục mở');
      }
    }
  });

  test('US-60 page review: bấm một màn thì mở tab Review với bảng 8 điểm, Ngưỡng đạt: 4, reviewer, ghi chú và mục sửa theo mức', async ({ page }) => {
    const { frames } = await readReviewRound(WS, REVIEWED);
    const review = frames.get('S07')!;
    await openReviewPage(page, REVIEWED);
    await card(page, 'S07').locator('.review-frame__label').click();
    await expect(card(page, 'S07')).toHaveClass(/is-selected/);
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).locator('.verdict')).toHaveText(computeVerdict(review.scores, review.fixes));
    expect(await panel(page).locator('.rubric__row').evaluateAll((rows) => rows.map((row) => [row.querySelector('.rubric__name')?.textContent, row.querySelector('.rubric__val')?.textContent]))).toEqual(
      CRITERIA.map(({ key, label }) => [label, String(review.scores[key])]),
    );
    await expect(panel(page)).toContainText('Ngưỡng đạt: 4');
    await expect(panel(page)).toContainText(review.reviewer);
    if (review.notes) await expect(panel(page)).toContainText(review.notes);
    for (const fix of review.fixes) {
      const row = panel(page).locator(`.fix[data-fix="${fix.id}"]`);
      await expect(row.locator('.fix__node')).toHaveText(`${fix.id} ${fix.node}`);
      await expect(row.locator('.fix__text')).toHaveText(fix.problem);
      await expect(row.locator('.fix__prop')).toHaveText(`Đề xuất: ${fix.proposal}`);
      await expect(row.locator('.status')).toHaveText({ open: 'Mở', fixed: 'Đã sửa', verified: 'Đã xác nhận' }[fix.status]);
    }

    // Frame chưa chấm: panel báo chưa được chấm.
    await card(page, 'S07@het-gio').locator('.review-frame__label').click();
    await expect(page.getByText('Màn này chưa được chấm ở vòng 1.')).toBeVisible();
  });

  test('US-60 page review: project chưa có vòng nào hiện page Review v1 rỗng kèm câu lệnh studio review start', async ({ page }) => {
    await openReviewPage(page, EMPTY);
    await expect(page.locator('.review-empty')).toBeVisible();
    await expect(page.locator('.review-empty')).toContainText('Chưa có vòng review');
    await expect(page.locator('.review-empty .command__text')).toContainText(`studio review start ${WS}/${EMPTY} --frames`);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`US-60 page review: ảnh chuẩn review-page default và empty (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openReviewPage(page, REVIEWED);
      await imagesLoaded(page.locator('.review-grid'));
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`review-page-default-${scheme}.png`);

      await openReviewPage(page, EMPTY);
      await expect(page.locator('.review-empty')).toBeVisible();
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`review-page-empty-${scheme}.png`);
    });
  }
});

test.describe('US-60 panel review', () => {
  test('US-60 panel review: sửa file review trong STUDIO_HOME thì panel đổi trạng thái mục sửa và verdict trong tối đa 2 s', async ({ page }) => {
    const file = join(reviewRoundDir(WS, LIVE), 'frames/S07.json');
    const original = await readFile(file, 'utf8');
    try {
      await openReviewPage(page, LIVE);
      await card(page, 'S07').locator('.review-frame__label').click();
      const status = panel(page).locator('.fix[data-fix="F1"] .status');
      await expect(status).toHaveText('Mở');
      await expect(panel(page).locator('.verdict')).toHaveText('REVISE');

      const review = JSON.parse(original) as ReviewFrame;
      review.fixes[0]!.status = 'fixed';
      await writeFile(file, `${JSON.stringify(review, null, 2)}\n`);
      await expect(status).toHaveText('Đã sửa', { timeout: 2000 });
      // Thẻ điểm trên lưới cũng đổi: hết mục mở.
      await expect(card(page, 'S07').locator('.sevline')).toHaveText('Không còn mục mở', { timeout: 2000 });

      // Nâng mọi điểm lên 4 và để verdict sai trong file: verdict hiện ra là verdict tính lại (PASS).
      for (const { key } of CRITERIA) review.scores[key] = Math.max(4, review.scores[key]);
      review.verdict = 'REVISE';
      expect(computeVerdict(review.scores, review.fixes)).toBe('PASS');
      await writeFile(file, `${JSON.stringify(review, null, 2)}\n`);
      await expect(panel(page).locator('.verdict')).toHaveText('PASS', { timeout: 2000 });
      await expect(page.locator('[data-frame-row="S07"]').getByRole('img', { name: 'PASS' })).toBeVisible({ timeout: 2000 });
    } finally {
      await writeFile(file, original);
    }
  });
});

test.describe('US-61 so sánh', () => {
  let before = '';
  let after = '';

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    const snapshots = join(reviewRoundDir(WS, COMPARE), 'snapshots');
    // Chốt ảnh vòng 1 bằng CLI thật (qua server đang chạy) trước khi sửa frame; lần chạy lặp thì ảnh chốt đã có.
    if (!(await stat(snapshots).catch(() => null))) await cli(['review', 'snapshot', `${WS}/${COMPARE}`, '--json']);
    const reviews = await request<{ rounds: Array<{ frames: Array<{ frame: string; snapshots: Array<{ version: string; themes: string[] }> }> }> }>('GET', `/api/projects/${WS}/${COMPARE}/reviews`);
    const pinned = reviews.json.rounds[0]!.frames.find((item) => item.frame === 'S07')!.snapshots;
    expect(pinned.length).toBe(1);
    before = pinned[0]!.version;
    expect(pinned[0]!.themes.sort()).toEqual(['dark', 'light']);

    // Sửa S07 trong bản chép: đổi số câu và câu hỏi, ra phiên bản thứ hai có ảnh trong .studio.
    const screen = join(projectDir(WS, COMPARE), 'screens/S07/index.html');
    const html = await readFile(screen, 'utf8');
    if (html.includes('Câu 12 / 30')) {
      await writeFile(screen, html.replace('Câu 12 / 30', 'Câu 13 / 30').replace('Khi gặp biển báo “Dừng lại”, người lái xe phải làm gì?', 'Biển báo nào cấm xe ô tô rẽ trái?'));
    }
    await waitFor(async () => {
      after = await frameVersion(COMPARE, 'S07');
      return after !== '' && after !== before;
    }, { timeoutMs: 60_000 });
    await waitForSnapshots(WS, COMPARE);
    await waitForSnapshots(WS, COMPARE, 'dark');
  });

  const overlay = (page: Page) => page.getByTestId('compare-overlay');
  const modes = (page: Page) => overlay(page).getByRole('radiogroup', { name: 'Kiểu so sánh' });

  async function openCompare(page: Page): Promise<void> {
    await openReviewPage(page, COMPARE);
    await card(page, 'S07').locator('.review-frame__label').click();
    await panel(page).getByRole('button', { name: 'So sánh phiên bản' }).click();
    await expect(overlay(page)).toBeVisible();
  }

  test('US-61 so sánh: mặc định Cạnh nhau, trái là ảnh chốt vòng 1, phải là phiên bản hiện tại', async ({ page }) => {
    await openCompare(page);
    await expect(overlay(page)).toHaveAttribute('data-mode', 'side');
    await expect(overlay(page).getByLabel('Phiên bản trái')).toHaveValue(before);
    await expect(overlay(page).getByLabel('Phiên bản phải')).toHaveValue(after);
    await expect(overlay(page).locator('.cmp-label').first()).toContainText('v1 · vòng 1');
    await expect(overlay(page).locator('.cmp-label').last()).toContainText('v2 · hiện tại');
    await imagesLoaded(page.getByTestId('compare-side'));
  });

  test('US-61 so sánh: phím 1, 2, 3 đổi kiểu Cạnh nhau, Thanh trượt, Khác biệt; Esc đóng và trả focus về nút So sánh', async ({ page }) => {
    await openCompare(page);
    const expectMode = async (mode: string, label: string) => {
      await expect(overlay(page)).toHaveAttribute('data-mode', mode);
      await expect(page.getByTestId(`compare-${mode}`)).toBeVisible();
      await expect(modes(page).getByRole('radio', { checked: true })).toContainText(label);
    };
    await page.keyboard.press('2');
    await expectMode('slider', 'Thanh trượt');
    await page.keyboard.press('3');
    await expectMode('diff', 'Khác biệt');
    await page.keyboard.press('1');
    await expectMode('side', 'Cạnh nhau');
    await page.keyboard.press('3');
    await expectMode('diff', 'Khác biệt');
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await expect(panel(page).getByRole('button', { name: 'So sánh phiên bản' })).toBeFocused();
  });

  test('US-61 so sánh: % trên UI bằng percent của compare API sau khi định dạng', async ({ page }) => {
    await openCompare(page);
    const response = page.waitForResponse((candidate) => /\/api\/projects\/[^/]+\/[^/]+\/compare\?/.test(candidate.url()));
    await page.keyboard.press('3');
    const sent = new URL((await response).url()).searchParams;
    expect(sent.get('frame')).toBe('S07');
    expect(sent.get('a')).toBe(before);
    expect(sent.get('b')).toBe(after);
    expect(sent.get('theme')).toBe('light');

    // Gọi API độc lập với cùng tham số rồi định dạng theo vi: một chữ số thập phân, dấu phẩy.
    const api = await request<CompareResponse>('GET', `/api/projects/${WS}/${COMPARE}/compare?${sent}`);
    expect(api.status).toBe(200);
    const { percent } = api.json;
    expect(percent, 'hai phiên bản phải khác nhau một phần').toBeGreaterThanOrEqual(0.05);
    expect(percent).toBeLessThan(99.95);
    expect(api.json.changedPixels).toBeGreaterThan(0);
    await expect(page.getByTestId('compare-percent')).toHaveText(`${ONE_DECIMAL.format(percent)}% điểm ảnh khác`);
    await expect(page.getByTestId('compare-diff').locator('.cmp-diff__overlay')).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`US-61 so sánh: ảnh chuẩn review-compare default, slider, diff (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await openCompare(page);
      await imagesLoaded(page.getByTestId('compare-side'));
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`review-compare-default-${scheme}.png`);

      await page.keyboard.press('2');
      await imagesLoaded(page.getByTestId('compare-slider'));
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`review-compare-slider-${scheme}.png`);

      await page.keyboard.press('3');
      await expect(page.getByTestId('compare-percent')).toContainText('điểm ảnh khác');
      await imagesLoaded(page.getByTestId('compare-diff'));
      await page.mouse.move(2, 450);
      await expect(page).toHaveScreenshot(`review-compare-diff-${scheme}.png`);
    });
  }
});

test.describe('US-62 tổng quan', () => {
  test('US-62 tổng quan: số PASS/REVISE/chưa chấm, mục sửa còn mở, điểm trung bình, quy tắc và màn REVISE khớp số tính lại từ file', async ({ page }) => {
    const { round, frames } = await readReviewRound(WS, REVIEWED);
    const reviews = round.frames.map((frame) => frames.get(frame)).filter((review): review is ReviewFrame => review !== undefined);
    const verdicts = reviews.map((review) => computeVerdict(review.scores, review.fixes));
    const openFixes = reviews.flatMap((review) => review.fixes).filter((fix) => fix.status === 'open');
    const openOf = (severity: keyof typeof SEVERITY_LABEL) => openFixes.filter((fix) => fix.severity === severity).length;

    await openReviewPage(page, REVIEWED, 'overview-1');
    const main = page.getByRole('main', { name: 'Tổng quan vòng 1' });
    await expect(main).toBeVisible();
    await expect(main.locator('.ov__meta')).toContainText(`· ${round.frames.length} màn`);
    await expect(main.locator('.ov__head .chip')).toHaveText(round.status === 'open' ? 'Đang mở' : 'Đã đóng');

    await expect(main.locator('[data-stat="pass"] .stat__val')).toHaveText(String(verdicts.filter((verdict) => verdict === 'PASS').length));
    await expect(main.locator('[data-stat="revise"] .stat__val')).toHaveText(String(verdicts.filter((verdict) => verdict === 'REVISE').length));
    await expect(main.locator('[data-stat="unscored"] .stat__val')).toHaveText(String(round.frames.length - reviews.length));
    await expect(main.locator('[data-stat="open"] .stat__val')).toHaveText(String(openFixes.length));
    for (const severity of ['blocker', 'should', 'polish'] as const) {
      await expect(main.locator('[data-stat="open"]').getByLabel(`${SEVERITY_LABEL[severity]} ${openOf(severity)}`, { exact: true })).toContainText(`${SEVERITY_LABEL[severity]} ${openOf(severity)}`);
    }

    for (const { key, label } of CRITERIA) {
      const average = reviews.reduce((total, review) => total + review.scores[key], 0) / reviews.length;
      const bar = main.locator(`[data-criterion="${key}"]`);
      await expect(bar).toContainText(label);
      await expect(bar.locator('.bar__val')).toHaveText(ONE_DECIMAL.format(average));
      if (average < 4) await expect(bar).toHaveClass(/bar--low/);
      else await expect(bar).not.toHaveClass(/bar--low/);
    }

    const rules = main.locator('.rules li');
    await expect(rules).toHaveCount(round.rules.length);
    for (const [index, rule] of round.rules.entries()) {
      await expect(rules.nth(index)).toContainText(rule.id);
      await expect(rules.nth(index)).toContainText(rule.text);
      await expect(rules.nth(index)).toContainText(`Phạm vi: ${rule.scope}`);
    }

    // Màn REVISE theo thứ tự của vòng, kèm điểm thấp nhất (tiêu chí đầu tiên đạt mức thấp nhất) và số mục còn mở.
    const revised = round.frames.filter((frame) => {
      const review = frames.get(frame);
      return review && computeVerdict(review.scores, review.fixes) === 'REVISE';
    });
    const rows = main.locator('.lrow');
    await expect(rows).toHaveCount(revised.length);
    for (const [index, frame] of revised.entries()) {
      const review = frames.get(frame)!;
      const lowest = CRITERIA.reduce((low, criterion) => (review.scores[criterion.key] < review.scores[low.key] ? criterion : low));
      await expect(rows.nth(index).locator('.lrow__name')).toContainText(frame);
      await expect(rows.nth(index).locator('.lrow__meta')).toHaveText(`Thấp nhất ${review.scores[lowest.key]} ở ${lowest.label} · Còn mở ${review.fixes.filter((fix) => fix.status === 'open').length}`);
    }

    // Bấm một màn REVISE: mở page của vòng và chọn màn đó.
    if (revised[0]) {
      await rows.first().click();
      await expect(page.locator('[data-page="review-1"]')).toHaveAttribute('aria-current', 'page');
      await expect(card(page, revised[0])).toHaveClass(/is-selected/);
    }
  });
});
