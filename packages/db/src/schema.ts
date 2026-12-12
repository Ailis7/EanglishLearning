import { sql } from 'drizzle-orm'
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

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

// DATABASE.md §2 dictionary tables. Rebuilt as a whole by the importer (staging schema + swap, ARCHITECTURE §6);
// ids are assigned by the importer, so they are plain bigint keys without identity.
const textArray = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`)

export const dictionarySource = pgTable('dictionary_source', {
  id: smallint('id').primaryKey(),
  code: text('code').notNull().unique('dictionary_source_code_unique'),
  name: text('name').notNull(),
  version: text('version').notNull(),
  license: text('license').notNull(),
  licenseUrl: text('license_url').notNull(),
  attribution: text('attribution').notNull(),
  sourceUrl: text('source_url').notNull(),
  importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow(),
})

export const dictionaryEntry = pgTable(
  'dictionary_entry',
  {
    id: bigint('id', { mode: 'number' }).primaryKey(),
    sourceId: smallint('source_id')
      .notNull()
      .references(() => dictionarySource.id, { onDelete: 'cascade' }),
    headword: text('headword').notNull(),
    headwordNorm: text('headword_norm').notNull(),
    headwordCompact: text('headword_compact').notNull(),
    pos: text('pos').notNull(),
    ipa: textArray('ipa'),
    wordCount: smallint('word_count').notNull(),
    tags: textArray('tags'),
    sourceRef: text('source_ref').notNull(),
    sortOrder: integer('sort_order').notNull(),
  },
  (t) => [
    // text_pattern_ops serves both equality and prefix (LIKE 'abc%') search for suggest.
    index('dictionary_entry_headword_norm_idx').using('btree', t.headwordNorm.op('text_pattern_ops')),
    index('dictionary_entry_headword_compact_idx').on(t.headwordCompact),
    index('dictionary_entry_headword_trgm_idx').using('gin', t.headwordNorm.op('gin_trgm_ops')),
    uniqueIndex('dictionary_entry_source_ref_uq').on(t.sourceId, t.sourceRef),
  ],
)

export const dictionarySense = pgTable(
  'dictionary_sense',
  {
    id: bigint('id', { mode: 'number' }).primaryKey(),
    entryId: bigint('entry_id', { mode: 'number' })
      .notNull()
      .references(() => dictionaryEntry.id, { onDelete: 'cascade' }),
    ordinal: smallint('ordinal').notNull(),
    gloss: text('gloss'),
    tags: textArray('tags'),
    examples: jsonb('examples')
      .notNull()
      .default(sql`'[]'::jsonb`),
  },
  (t) => [index('dictionary_sense_entry_idx').on(t.entryId, t.ordinal)],
)

export const dictionaryTranslation = pgTable(
  'dictionary_translation',
  {
    id: bigint('id', { mode: 'number' }).primaryKey(),
    senseId: bigint('sense_id', { mode: 'number' })
      .notNull()
      .references(() => dictionarySense.id, { onDelete: 'cascade' }),
    lang: text('lang').notNull(),
    text: text('text').notNull(),
    textNorm: text('text_norm').notNull(),
    senseHint: text('sense_hint'),
    sourceId: smallint('source_id')
      .notNull()
      .references(() => dictionarySource.id, { onDelete: 'cascade' }),
  },
  (t) => [
    index('dictionary_translation_sense_idx').on(t.senseId),
    index('dictionary_translation_text_norm_idx').on(t.textNorm),
    index('dictionary_translation_source_idx').on(t.sourceId),
    check('dictionary_translation_lang_check', sql`${t.lang} = 'ru'`),
  ],
)

export const FORM_KINDS = ['inflection', 'spelling_variant', 'misspelling', 'aspect_pair'] as const
export type FormKind = (typeof FORM_KINDS)[number]

export const dictionaryForm = pgTable(
  'dictionary_form',
  {
    id: bigint('id', { mode: 'number' }).primaryKey(),
    sourceId: smallint('source_id')
      .notNull()
      .references(() => dictionarySource.id, { onDelete: 'cascade' }),
    lang: text('lang').notNull(),
    formNorm: text('form_norm').notNull(),
    lemmaNorm: text('lemma_norm').notNull(),
    kind: text('kind').notNull(),
    tags: textArray('tags'),
  },
  (t) => [
    uniqueIndex('dictionary_form_uq').on(t.lang, t.formNorm, t.lemmaNorm, t.kind, t.sourceId),
    index('dictionary_form_lemma_idx').on(t.lang, t.lemmaNorm),
    index('dictionary_form_source_idx').on(t.sourceId),
    check('dictionary_form_lang_check', sql`${t.lang} IN ('en', 'ru')`),
    check(
      'dictionary_form_kind_check',
      sql`${t.kind} IN ('inflection', 'spelling_variant', 'misspelling', 'aspect_pair')`,
    ),
  ],
)

// DATABASE.md §2 dictionary_lexicon: real-word guard lexicons (BR-EVAL-07), single normalized words.
export const dictionaryLexicon = pgTable(
  'dictionary_lexicon',
  {
    lang: text('lang').notNull(),
    wordNorm: text('word_norm').notNull(),
  },
  (t) => [
    primaryKey({ name: 'dictionary_lexicon_pkey', columns: [t.lang, t.wordNorm] }),
    check('dictionary_lexicon_lang_check', sql`${t.lang} IN ('en', 'ru')`),
  ],
)

/** Tables rebuilt by the importer, in dependency order. */
export const DICTIONARY_TABLES = [
  'dictionary_source',
  'dictionary_entry',
  'dictionary_sense',
  'dictionary_translation',
  'dictionary_form',
  'dictionary_lexicon',
] as const
