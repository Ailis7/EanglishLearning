import { createScheduler } from '@el/core'
import { createDb, runMigrations } from '@el/db'
import { buildApp } from './app.js'
import { systemClock, TestClock } from './clock.js'
import { loadConfig } from './config.js'

// Without NODE_ENV: source run via tsx (`pnpm dev`) = development, compiled dist (`pnpm start`) = production.
// Avoids setting env vars in package scripts, which differs between Windows and Unix shells.
const runningFromSource = import.meta.url.endsWith('.ts')
const config = loadConfig({
  ...process.env,
  NODE_ENV: process.env.NODE_ENV ?? (runningFromSource ? 'development' : 'production'),
})
const db = createDb(config.databaseUrl)

try {
  await runMigrations(db)
} catch (err) {
  console.error('Database migration failed. Is PostgreSQL running? Try "pnpm db:up".\n', err)
  await db.close()
  process.exit(1)
}

const app = await buildApp({
  config,
  db,
  clock: config.env === 'test' ? new TestClock() : systemClock,
  // AGENTS.md §7: FSRS fuzz is off in tests (e2e runs the compiled server with NODE_ENV=test).
  scheduler: await createScheduler({ enableFuzz: config.env !== 'test' }),
})

const shutdown = async () => {
  await app.close()
  await db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

// ARCHITECTURE §9: loopback only.
await app.listen({ host: '127.0.0.1', port: config.port })
