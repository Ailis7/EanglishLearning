import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['packages/*/src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        // Component tests (AGENTS.md §7) for presentational components; they import Vue APIs explicitly.
        plugins: [vue()],
        resolve: { alias: { '~': fileURLToPath(new URL('./apps/web/app', import.meta.url)) } },
        test: {
          name: 'web',
          include: ['apps/web/tests/**/*.test.ts'],
          environment: 'happy-dom',
        },
      },
      {
        test: {
          name: 'integration',
          include: ['apps/server/tests/**/*.test.ts', 'packages/*/tests/**/*.test.ts'],
          environment: 'node',
          globalSetup: ['./tools/test/global-setup.ts'],
          fileParallelism: false,
          testTimeout: 20_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**/*.ts', 'packages/contracts/src/**/*.ts'],
      exclude: ['**/*.test.ts', 'packages/*/src/index.ts'],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        statements: 90,
        // AGENTS.md §7: core is gated on its own, not averaged with contracts.
        'packages/core/src/**/*.ts': { lines: 90, functions: 90, branches: 85, statements: 90 },
      },
    },
  },
})
