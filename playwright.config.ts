import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { E2E_LAN_FRAME_PORT, E2E_LAN_HOST, E2E_LAN_PORT, E2E_LOCAL_ORIGIN, E2E_LOCAL_PORT } from './apps/web/e2e/env';

const STUDIO_HOME = fileURLToPath(new URL('./fixtures/lan-sample', import.meta.url));

// One Studio server with a single LAN session is shared by every test, so tests run one at a time.
export default defineConfig({
  testDir: './apps/web/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  timeout: 30_000,
  use: {
    baseURL: E2E_LOCAL_ORIGIN,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      testMatch: /\.desktop\.spec\.ts$/,
      use: {
        browserName: 'chromium',
        viewport: { width: 1440, height: 900 },
        colorScheme: 'light',
        permissions: ['clipboard-read', 'clipboard-write'],
      },
    },
    {
      name: 'mobile',
      testMatch: /\.mobile\.spec\.ts$/,
      use: {
        browserName: 'chromium',
        viewport: { width: 412, height: 915 },
        isMobile: true,
        hasTouch: true,
        colorScheme: 'light',
      },
    },
  ],
  webServer: {
    command: 'npm run build -w @studio/web && npm start -w @studio/server',
    url: `${E2E_LOCAL_ORIGIN}/api/lan`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      STUDIO_HOME,
      STUDIO_PORT: String(E2E_LOCAL_PORT),
      STUDIO_LAN_HOST: E2E_LAN_HOST,
      STUDIO_LAN_PORT: String(E2E_LAN_PORT),
      STUDIO_LAN_FRAME_PORT: String(E2E_LAN_FRAME_PORT),
    },
  },
});
