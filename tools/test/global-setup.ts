import { createDb, runMigrations } from '@el/db'

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5433/english_learning_test'

/** Runs once per integration run: wait for the tmpfs test database and apply migrations. */
export default async function setup(): Promise<void> {
  const handle = createDb(TEST_DATABASE_URL)
  const deadline = Date.now() + 30_000
  for (;;) {
    try {
      await handle.pool.query('SELECT 1')
      break
    } catch (err) {
      if (Date.now() > deadline)
        throw new Error(`Test database not reachable at ${TEST_DATABASE_URL}`, { cause: err })
      await new Promise((r) => setTimeout(r, 500))
    }
  }
  await runMigrations(handle)
  await handle.close()
}
