import { sql } from 'drizzle-orm'
import { check, jsonb, pgTable, smallint, timestamp } from 'drizzle-orm/pg-core'

// DATABASE.md §3 app_settings: single row, validated in the application by mergeSettings().
export const appSettings = pgTable(
  'app_settings',
  {
    id: smallint('id').primaryKey(),
    settings: jsonb('settings').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('app_settings_single_row', sql`${t.id} = 1`)],
)
