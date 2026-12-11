import { eq, sql } from 'drizzle-orm'
import type { Db } from './client.js'
import { appSettings } from './schema.js'

export async function readStoredSettings(db: Db): Promise<unknown> {
  const rows = await db
    .select({ settings: appSettings.settings })
    .from(appSettings)
    .where(eq(appSettings.id, 1))
  return rows[0]?.settings ?? null
}

export async function writeSettings(db: Db, settings: unknown): Promise<void> {
  await db
    .insert(appSettings)
    .values({ id: 1, settings })
    .onConflictDoUpdate({ target: appSettings.id, set: { settings, updatedAt: sql`now()` } })
}
