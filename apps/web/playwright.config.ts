import { defineConfig } from '@playwright/test';

process.env.CODEPULSE_DISABLE_TELEMETRY = '1';
process.env.PLAYWRIGHT_TEST = '1';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    headless: true,
    viewport: { width: 1280, height: 800 }
  },
  reporter: 'list'
});
