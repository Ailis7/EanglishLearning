import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import type { DbHandle } from './client.js'

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../migrations', import.meta.url))

// Arbitrary constant key for pg_advisory_lock so two processes never migrate at the same time (DATABASE §6).
const MIGRATION_LOCK_KEY = 7_311_001

export async function runMigrations(handle: DbHandle, migrationsFolder = MIGRATIONS_FOLDER): Promise<void> {
  const client = await handle.pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY])
    await migrate(handle.db, { migrationsFolder })
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined)
    client.release()
  }
}
