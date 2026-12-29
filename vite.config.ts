import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the page also works from a GitHub Pages subfolder.
  base: './',
  test: {
    // tests/browser is run by Playwright, not Vitest.
    include: ['tests/unit/**/*.test.ts'],
  },
});
