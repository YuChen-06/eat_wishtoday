import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['packages/**/*.test.ts', 'apps/web/**/*.test.ts', 'apps/api/**/*.test.ts'], exclude: ['**/node_modules/**','**/dist/**','**/*.integration.test.ts'] } },
      { test: { name: 'integration', globalSetup: ['./tests/integration/setup.ts'], include: ['apps/api/**/*.integration.test.ts', 'packages/db/**/*.integration.test.ts', 'tests/integration/**/*.test.ts'], fileParallelism: false, testTimeout: 30000, hookTimeout: 60000 } }
    ]
  }
});
