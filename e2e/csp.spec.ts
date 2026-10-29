import { cp, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createWorkspace, projectDir } from '../packages/core/dist/index.js';
import { startServer, type RunningServer } from '../apps/server/dist/main.js';

const sample = resolve(import.meta.dirname, '../fixtures/sample-project');
const ref = 'starnest/hoc-lai-o-to';

// 1×1 PNG, dùng làm ảnh cùng origin (đối chứng: CSP không chặn nhầm ảnh hợp lệ).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

// Renderer giả: test này kiểm CSP của 4318, không cần pool Chromium thứ hai.
const idleRenderer = {
  concurrency: 1,
  start: async () => {},
  close: async () => {},
  render: async () => {
    throw new Error('không dùng trong e2e CSP');
  },
};

let home: string;
let server: RunningServer;

test.beforeAll(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'studio-e2e-')));
  await createWorkspace({ home, name: 'Starnest', slug: 'starnest' });
  const dir = projectDir(home, 'starnest', 'hoc-lai-o-to');
  await cp(sample, dir, { recursive: true });
  await writeFile(
    join(dir, 'screens/S01/csp-probe.html'),
    '<!doctype html><html><body><img id="remote" src="https://example.com/x.png"><img id="local" src="local.png"></body></html>',
  );
  await writeFile(join(dir, 'screens/S01/local.png'), PNG);
  server = await startServer({ home, port: 0, framePort: 0, logger: false, core: { renderer: idleRenderer } });
});

test.afterAll(async () => {
  await server?.stop();
  await rm(home, { recursive: true, force: true });
});

test('AC18: ảnh https://example.com/x.png trong frame trên 4318 bị CSP chặn, không có request ra mạng', async ({ page }) => {
  const reached: string[] = [];
  const blocked: string[] = [];
  const consoleErrors: string[] = [];
  // Nếu CSP không chặn, request tới được lớp mạng và route này trả ảnh thật: test sẽ thấy ảnh tải được.
  await page.route(/^https?:\/\/example\.com\//, (route) => {
    reached.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  page.on('requestfailed', (request) => blocked.push(`${request.url()} ${request.failure()?.errorText ?? ''}`));
  page.on('console', (message) => message.type() === 'error' && consoleErrors.push(message.text()));

  const response = await page.goto(`http://127.0.0.1:${server.framePort}/${ref}/screens/S01/csp-probe.html`);
  expect(response?.status()).toBe(200);
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
  await page.waitForLoadState('load');

  // Runtime được chèn vào trang.
  await expect(page.locator('script[src="/__studio/runtime.js"]')).toHaveCount(1);

  // Ảnh cùng origin tải được (đối chứng), ảnh từ mạng thì không.
  await expect.poll(() => page.evaluate(() => (document.querySelector('#local') as HTMLImageElement).naturalWidth)).toBe(1);
  const remote = await page.evaluate(() => {
    const img = document.querySelector('#remote') as HTMLImageElement;
    return { complete: img.complete, naturalWidth: img.naturalWidth };
  });
  expect(remote.naturalWidth).toBe(0);

  expect(reached, 'request tới example.com không được lọt qua CSP').toEqual([]);
  expect(blocked.some((entry) => entry.startsWith('https://example.com/x.png'))).toBe(true);
  expect(blocked.find((entry) => entry.startsWith('https://example.com/x.png'))).toMatch(/csp/i);
  expect(consoleErrors.some((text) => /Content Security Policy/i.test(text) && text.includes('example.com'))).toBe(true);
});

test('AC18: trang 4318 không fetch được ra mạng (connect-src theo default-src)', async ({ page }) => {
  await page.goto(`http://127.0.0.1:${server.framePort}/${ref}/screens/S01/csp-probe.html`);
  const outcome = await page.evaluate(() => fetch('https://example.com/').then(() => 'đã ra mạng', () => 'bị chặn'));
  expect(outcome).toBe('bị chặn');
});
