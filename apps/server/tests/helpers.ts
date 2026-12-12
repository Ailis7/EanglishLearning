import { createScheduler } from '@el/core'
import { createDb, PERSONAL_TABLES, type DbHandle } from '@el/db'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { TestClock } from '../src/clock.js'
import { loadConfig, type AppConfig } from '../src/config.js'

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5433/english_learning_test'

export interface TestContext {
  app: FastifyInstance
  db: DbHandle
  clock: TestClock
  config: AppConfig
}

export async function createTestApp(
  overrides: Partial<AppConfig> = {},
  setup?: (app: FastifyInstance) => void,
  databaseUrl: string = TEST_DATABASE_URL,
): Promise<TestContext> {
  const config = { ...loadConfig({ NODE_ENV: 'test', DATABASE_URL: databaseUrl }), ...overrides }
  const db = createDb(databaseUrl)
  const clock = new TestClock()
  const scheduler = await createScheduler({ enableFuzz: false })
  const app = await buildApp({ config, db, clock, scheduler }, { logger: false })
  setup?.(app)
  await app.ready()
  return { app, db, clock, config }
}

/** Truncates personal tables between tests. */
export async function resetDb(db: DbHandle): Promise<void> {
  await db.pool.query(`TRUNCATE ${PERSONAL_TABLES.join(', ')} RESTART IDENTITY CASCADE`)
}

/** Default headers for injected requests: an allowed Host. */
export const HOST = { host: 'localhost:3001' }
