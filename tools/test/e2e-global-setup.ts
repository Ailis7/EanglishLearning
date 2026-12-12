import { fileURLToPath } from 'node:url'
import { createDb, runMigrations } from '@el/db'
import { rebuildDictionary } from '@el/dictionary-import'

// E2E: the test database gets the small fixture dictionary (AGENTS.md §7: fixtures, never the full dump).
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5433/english_learning_test'
const fixture = (name: string) =>
  fileURLToPath(new URL(`../../packages/dictionary-import/fixtures/${name}`, import.meta.url))

export default async function setup(): Promise<void> {
  const db = createDb(TEST_DATABASE_URL)
  try {
    await runMigrations(db)
    await rebuildDictionary(db.pool, {
      kaikkiEn: {
        path: fixture('kaikki-en-sample.jsonl'),
        version: 'fixture',
        sourceUrl: 'https://example.test/kaikki',
      },
    })
  } finally {
    await db.close()
  }
}
