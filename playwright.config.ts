import { defineConfig, devices } from '@playwright/test';
import { API_PORT, E2E_HOME, FRAME_PORT, WEB_PORT } from './e2e/support/env.js';

export default defineConfig({
  testDir: './e2e',
  // Một worker: các test dùng chung một STUDIO_HOME và test hiệu năng cần máy rảnh.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env['CI'],
  reporter: 'list',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.001, stylePath: './e2e/support/hide-check-counts.css' } },
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    headless: true,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /webkit\.spec\.ts$/ },
    // WebKit chỉ chạy test cử chỉ Safari bằng sự kiện tổng hợp (Playwright WebKit không sinh được gesture thật).
    // Ngoài ra chạy các E2E của US-14, US-15 (e4-canvas) và US-20 đến US-22, US-30 đến US-33 (e6-inspect, e7-comments): chọn theo
    // mã US trong tên test. Phần WebKit không làm được thì test.skip theo browserName, kèm lý do (clipboard, CDP pinch).
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testMatch: [/webkit\.spec\.ts$/, /e4-canvas\.spec\.ts$/, /e6-inspect\.spec\.ts$/, /e7-comments\.spec\.ts$/],
      grep: /US-(14|15|20|21|22|30|31|32|33)\b|WebKit/,
    },
  ],
  webServer: [
    {
      command: 'node e2e/support/serve.mjs',
      url: `http://127.0.0.1:${API_PORT}/api/workspaces`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { STUDIO_HOME: E2E_HOME, STUDIO_API_PORT: String(API_PORT), STUDIO_FRAME_PORT: String(FRAME_PORT) },
    },
    {
      command: 'npm run dev -w @studio/web',
      url: `http://127.0.0.1:${WEB_PORT}`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { STUDIO_API_PORT: String(API_PORT), STUDIO_WEB_PORT: String(WEB_PORT), VITE_FRAME_PORT: String(FRAME_PORT) },
    },
  ],
});
