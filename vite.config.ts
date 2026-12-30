import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the page also works from a GitHub Pages subfolder.
  base: './',
  // Found only once a worker starts, they would make the development server reload the page.
  optimizeDeps: { include: ['mediabunny', 'preact', 'preact/hooks'] },
  build: { rolldownOptions: { input: ['index.html', 'transition.html', 'long-test.html'] } },
  test: {
    // tests/browser is run by Playwright, not Vitest.
    include: ['tests/unit/**/*.test.ts'],
  },
});
