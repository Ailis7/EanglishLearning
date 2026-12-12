import { defineConfig, devices } from '@playwright/test'

// E2E runs against the production build served by Fastify (catches build-only issues, e.g. pdf.js worker).
// NODE_ENV=test enables the test-only endpoints (clock, reset).
const PORT = 3101
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5433/english_learning_test'

// PW_CHROMIUM_EXECUTABLE lets CI/containers reuse a pre-installed Chromium instead of `playwright install chromium`.
const executablePath = process.env.PW_CHROMIUM_EXECUTABLE
const projects = [
  {
    name: 'chrome',
    use: {
      ...devices['Desktop Chrome'],
      // Installed Google Chrome by default (the owner's browser); a pre-installed Chromium in containers.
      ...(executablePath
        ? { channel: 'chromium', launchOptions: { executablePath } }
        : { channel: 'chrome' }),
    },
  },
]
// Edge is installed on the owner's Windows machine: `pnpm test:e2e:edge` selects it (`pnpm test:e2e` runs chrome only).
projects.push({ name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } })

export default defineConfig({
  testDir: './e2e',
  globalSetup: './tools/test/e2e-global-setup.ts',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects,
  webServer: {
    command: 'node apps/server/dist/main.js',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    env: {
      NODE_ENV: 'test',
      SERVER_PORT: String(PORT),
      DATABASE_URL: TEST_DATABASE_URL,
      STATIC_DIR: 'apps/web/.output/public',
    },
  },
})
