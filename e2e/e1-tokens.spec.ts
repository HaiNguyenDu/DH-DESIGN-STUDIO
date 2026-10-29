import { expect, test } from '@playwright/test';
import tokens from '../apps/web/src/styles/studio-tokens.json' with { type: 'json' };

// T1: trang mẫu token của Studio khớp spec token của mockup (studio-tokens.json) ở cả sáng và tối.
// Chạy sớm nhất (tên e1-) vì không cần dữ liệu.
for (const scheme of ['light', 'dark'] as const) {
  test(`trang mẫu token khớp spec của mockup, theme ${scheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/__tokens');
    await expect(page.getByTestId('tokens-page')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-studio-theme', scheme);

    // Mỗi biến màu có giá trị tính được đúng bằng giá trị của theme trong spec.
    const colors = tokens.color as Record<string, { $value: Record<'light' | 'dark', string> }>;
    const computed = await page.evaluate((names) => {
      const style = getComputedStyle(document.documentElement);
      return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(`--color-${name}`).trim()]));
    }, Object.keys(colors));
    for (const [name, token] of Object.entries(colors)) expect(computed[name], `--color-${name}`).toBe(token.$value[scheme]);

    // Chữ, khoảng cách, bo góc: giá trị tính được trên mẫu đúng spec.
    for (const [name, token] of Object.entries(tokens.typography)) {
      const sample = page.locator(`[data-token="--text-${name}-size"]`);
      await expect(sample).toHaveCSS('font-size', token.$value.fontSize);
      await expect(sample).toHaveCSS('line-height', token.$value.lineHeight);
      await expect(sample).toHaveCSS('font-weight', String(token.$value.fontWeight));
    }
    await expect(page.locator('[data-token="--radius-lg"] span').first()).toHaveCSS('border-radius', '12px');
    await expect(page.locator('[data-token="--space-md"] span').first()).toHaveCSS('width', '16px');

    // Font đóng gói cục bộ, không tải từ mạng.
    const fontFaces = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family);
    });
    expect(fontFaces.some((family) => family.includes('Inter'))).toBe(true);
    expect(await page.evaluate(() => performance.getEntriesByType('resource').filter((entry) => /googleapis|gstatic/.test(entry.name)).length)).toBe(0);

    await expect(page).toHaveScreenshot(`e1-tokens-${scheme}.png`, { fullPage: true });
  });
}

test('giảm chuyển động: thời lượng token về 0 ms và animation tắt', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/__tokens');
  const durations = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return ['fast', 'base', 'moderate', 'camera', 'slide', 'flash', 'spin', 'shimmer'].map((name) => style.getPropertyValue(`--dur-${name}`).trim());
  });
  expect(durations.every((value) => value === '0ms')).toBe(true);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.reload();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dur-camera').trim())).toBe('240ms');
});
