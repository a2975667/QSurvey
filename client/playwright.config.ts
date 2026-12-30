import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './browser-tests',
  outputDir: '/tmp/qsurvey-playwright-results',
  reporter: 'list',
  use: {
    browserName: 'chromium',
    viewport: { width: 320, height: 900 },
  },
});
