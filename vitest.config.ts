import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@ecommerce/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@api': path.resolve(__dirname, 'apps/api/src'),
    },
  },
  test: {
    environment: 'node',
    globals: false,
    include: ['tests/**/*.test.ts'],
    exclude: [
      'tests/e2e/**',
      'tests/rtl/**',
      'tests/responsive/**',
      '**/node_modules/**',
      '**/dist/**',
    ],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    pool: 'forks',
    env: {
      NODE_ENV: 'test',
    },
  },
});
