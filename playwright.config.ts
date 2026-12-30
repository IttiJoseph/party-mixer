import { defineConfig } from '@playwright/test';

const URL = 'http://localhost:5199';

export default defineConfig({
  // Without this, Playwright also picks up the Vitest files.
  testDir: 'tests/browser',
  fullyParallel: true,
  use: {
    baseURL: URL,
    // Installed Chrome: the bundled Chromium can't decode AAC.
    channel: 'chrome',
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] },
  },
  webServer: { command: 'npx vite --port 5199 --strictPort', url: URL, reuseExistingServer: true },
});
