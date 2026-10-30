import { defineConfig, devices } from '@playwright/test';
import {
  E2E_FRAME_PORT,
  E2E_LAN_FRAME_PORT,
  E2E_LAN_HOME,
  E2E_LAN_HOST,
  E2E_LAN_PORT,
  E2E_LAN_SEED,
  E2E_LOCAL_PORT,
  E2E_WEB_ORIGIN,
  E2E_WEB_PORT,
} from './e2e/lan/env.js';
import { API_PORT, E2E_HOME, FRAME_PORT, LAN_FRAME_PORT, LAN_PORT, WEB_PORT } from './e2e/support/env.js';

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
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: [/webkit\.spec\.ts$/, /\/lan\//] },
    // WebKit chỉ chạy test cử chỉ Safari bằng sự kiện tổng hợp (Playwright WebKit không sinh được gesture thật).
    // Ngoài ra chạy các E2E của US-14, US-15 (e4-canvas) và US-20 đến US-22, US-30 đến US-33 (e6-inspect, e7-comments), US-50 và US-51 (e11-prototype), E12 (e12-lan): chọn theo
    // mã US trong tên test. Phần WebKit không làm được thì test.skip theo browserName, kèm lý do (clipboard, CDP pinch).
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testMatch: [/webkit\.spec\.ts$/, /e4-canvas\.spec\.ts$/, /e6-inspect\.spec\.ts$/, /e7-comments\.spec\.ts$/, /e11-prototype\.spec\.ts$/, /e12-lan\.spec\.ts$/],
      grep: /US-(14|15|20|21|22|30|31|32|33|50|51)\b|E12\b|WebKit/,
    },
    // LAN viewing: its own stack (see e2e/lan/env.ts); desktop 1440×900 for the dialog, phone 412×915 for the LAN link.
    {
      name: 'lan-desktop',
      testDir: './e2e/lan',
      testMatch: /\.desktop\.spec\.ts$/,
      use: {
        browserName: 'chromium',
        baseURL: E2E_WEB_ORIGIN,
        viewport: { width: 1440, height: 900 },
        colorScheme: 'light',
        permissions: ['clipboard-read', 'clipboard-write'],
      },
    },
    {
      name: 'lan-mobile',
      testDir: './e2e/lan',
      testMatch: /\.mobile\.spec\.ts$/,
      use: {
        browserName: 'chromium',
        baseURL: E2E_WEB_ORIGIN,
        viewport: { width: 412, height: 915 },
        isMobile: true,
        hasTouch: true,
        colorScheme: 'light',
      },
    },
  ],
  webServer: [
    {
      command: 'node e2e/support/serve.mjs',
      url: `http://127.0.0.1:${API_PORT}/api/workspaces`,
      timeout: 60_000,
      reuseExistingServer: false,
      // STUDIO_LAN_HOST (nếu có trong môi trường) đi qua nguyên vẹn; không có thì server tự chọn IP LAN của máy.
      env: {
        STUDIO_HOME: E2E_HOME,
        STUDIO_API_PORT: String(API_PORT),
        STUDIO_FRAME_PORT: String(FRAME_PORT),
        STUDIO_LAN_PORT: String(LAN_PORT),
        STUDIO_LAN_FRAME_PORT: String(LAN_FRAME_PORT),
      },
    },
    {
      command: 'npm run dev -w @studio/web',
      url: `http://127.0.0.1:${WEB_PORT}`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { STUDIO_API_PORT: String(API_PORT), STUDIO_WEB_PORT: String(WEB_PORT), VITE_FRAME_PORT: String(FRAME_PORT) },
    },
    // The LAN listener serves the web build, so build it before starting the server.
    {
      command: 'npm run build -w @studio/web && node e2e/support/serve.mjs',
      url: `http://127.0.0.1:${E2E_LOCAL_PORT}/api/lan`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        STUDIO_HOME: E2E_LAN_HOME,
        STUDIO_SEED: E2E_LAN_SEED,
        STUDIO_API_PORT: String(E2E_LOCAL_PORT),
        STUDIO_FRAME_PORT: String(E2E_FRAME_PORT),
        STUDIO_LAN_HOST: E2E_LAN_HOST,
        STUDIO_LAN_PORT: String(E2E_LAN_PORT),
        STUDIO_LAN_FRAME_PORT: String(E2E_LAN_FRAME_PORT),
      },
    },
    {
      command: 'npm run dev -w @studio/web',
      url: E2E_WEB_ORIGIN,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { STUDIO_API_PORT: String(E2E_LOCAL_PORT), STUDIO_WEB_PORT: String(E2E_WEB_PORT), VITE_FRAME_PORT: String(E2E_FRAME_PORT) },
    },
  ],
});
