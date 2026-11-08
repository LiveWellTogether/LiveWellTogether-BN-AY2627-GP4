import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

// The AI prompt evaluation is a report generator, not part of the fast test suite.
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['src/ai/eval/**/*.eval.ts'],
  },
});
