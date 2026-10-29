import { expect, test } from '@playwright/test';

test('Chromium headless chạy được và render DOM', async ({ page }) => {
  await page.setContent('<main><h1>Design Studio</h1></main>');
  await expect(page.getByRole('heading', { name: 'Design Studio' })).toBeVisible();
});
