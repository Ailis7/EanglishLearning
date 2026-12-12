import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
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

// DATABASE.md §3 personal tables (Phase 3). Ids are identities; times default to now().
// Hand-written parts live in the custom migration 0005_vocabulary_constraints: the deferrable ordinal constraint and
// the composite word_occurrence → reading_session foreign key with ON DELETE SET NULL (reading_session_id).
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

export const userWord = pgTable(
  'user_word',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    text: text('text').notNull(),
    textNorm: text('text_norm').notNull(),
    textCompact: text('text_compact').notNull(),
    wordCount: smallint('word_count').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // BR-VOC-01: no duplicates (well-known = well known).
    unique('user_word_text_compact_uq').on(t.textCompact),
    index('user_word_text_trgm_idx').using('gin', t.textNorm.op('gin_trgm_ops')),
    check('user_word_text_length', sql`char_length(${t.text}) BETWEEN 1 AND 80`),
    check('user_word_word_count', sql`${t.wordCount} BETWEEN 1 AND 8`),
    check('user_word_status_check', sql`${t.status} IN ('active', 'suspended')`),
  ],
)

export const practiceTranslation = pgTable(
  'practice_translation',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userWordId: integer('user_word_id')
      .notNull()
      .references(() => userWord.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    textNorm: text('text_norm').notNull(),
    pos: text('pos'),
    senseGloss: text('sense_gloss'),
    origin: text('origin').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    ordinal: smallint('ordinal').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('practice_translation_text_uq').on(t.userWordId, t.textNorm),
    index('practice_translation_text_trgm_idx').using('gin', t.textNorm.op('gin_trgm_ops')),
    check('practice_translation_text_length', sql`char_length(${t.text}) BETWEEN 1 AND 120`),
    check('practice_translation_origin_check', sql`${t.origin} IN ('dictionary', 'user')`),
  ],
)

export const readingSession = pgTable(
  'reading_session',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    pdfFingerprint: text('pdf_fingerprint').notNull(),
    fileName: text('file_name').notNull(),
    pageCount: integer('page_count').notNull(),
    fileSize: bigint('file_size', { mode: 'number' }).notNull(),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('reading_session_id_fingerprint_uq').on(t.id, t.pdfFingerprint),
    index('reading_session_fingerprint_idx').on(t.pdfFingerprint),
    check('reading_session_page_count', sql`${t.pageCount} >= 1`),
  ],
)

export const wordOccurrence = pgTable(
  'word_occurrence',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userWordId: integer('user_word_id')
      .notNull()
      .references(() => userWord.id, { onDelete: 'cascade' }),
    readingSessionId: integer('reading_session_id'),
    pdfFingerprint: text('pdf_fingerprint').notNull(),
    fileName: text('file_name').notNull(),
    pageNumber: integer('page_number').notNull(),
    selectedText: text('selected_text').notNull(),
    contextSentence: text('context_sentence').notNull(),
    contextHash: uuid('context_hash').notNull(),
    selectionStart: integer('selection_start').notNull(),
    selectionEnd: integer('selection_end').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // BR-OCC-02
    unique('word_occurrence_uq').on(t.userWordId, t.pdfFingerprint, t.pageNumber, t.contextHash),
    index('word_occurrence_fingerprint_idx').on(t.pdfFingerprint, t.userWordId),
    check('word_occurrence_page_number', sql`${t.pageNumber} >= 1`),
    check('word_occurrence_context_length', sql`char_length(${t.contextSentence}) <= 300`),
    check(
      'word_occurrence_selection',
      // Offsets are UTF-16 code units (JavaScript string indexes), which char_length (code points) cannot check;
      // the upper bound is validated by the API after NFC normalization.
      sql`0 <= ${t.selectionStart} AND ${t.selectionStart} < ${t.selectionEnd}`,
    ),
  ],
)

// Mirrors the ts-fsrs 6 FSRS-6 card (BR-FSRS-05); the id is also the ts-fsrs cardId (fuzz seed).
export const card = pgTable(
  'card',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userWordId: integer('user_word_id')
      .notNull()
      .references(() => userWord.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(),
    fsrsModel: text('fsrs_model').notNull().default('FSRS-6'),
    state: smallint('state').notNull(),
    scheduleStatus: text('schedule_status').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    stability: doublePrecision('stability').notNull(),
    difficulty: doublePrecision('difficulty').notNull(),
    scheduledDays: doublePrecision('scheduled_days').notNull(),
    learningStep: integer('learning_step').notNull(),
    reps: integer('reps').notNull(),
    lapses: integer('lapses').notNull(),
    lastReviewAt: timestamp('last_review_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('card_word_direction_uq').on(t.userWordId, t.direction),
    unique('card_id_word_uq').on(t.id, t.userWordId),
    check('card_direction_check', sql`${t.direction} IN ('ru_en', 'en_ru')`),
    check('card_fsrs_model_check', sql`${t.fsrsModel} IN ('FSRS-6')`),
    check('card_state_check', sql`${t.state} BETWEEN 0 AND 3`),
    check('card_schedule_status_check', sql`${t.scheduleStatus} IN ('new', 'learning', 'review')`),
    check('card_stability_check', sql`${t.stability} >= 0`),
    check('card_difficulty_check', sql`${t.difficulty} BETWEEN 0 AND 10`),
    check('card_scheduled_days_check', sql`${t.scheduledDays} >= 0`),
    check('card_learning_step_check', sql`${t.learningStep} >= 0`),
    check('card_reps_check', sql`${t.reps} >= 0 AND ${t.lapses} >= 0`),
    check('card_last_review_check', sql`(${t.state} = 0) = (${t.lastReviewAt} IS NULL)`),
  ],
)

// attempt_id gets its foreign key to attempt in Phase 5, when the attempt table exists.
export const reviewLog = pgTable(
  'review_log',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    cardId: integer('card_id')
      .notNull()
      .references(() => card.id, { onDelete: 'cascade' }),
    attemptId: integer('attempt_id'),
    rating: smallint('rating').notNull(),
    reviewTime: timestamp('review_time', { withTimezone: true }).notNull(),
    preState: smallint('pre_state').notNull(),
    preScheduleStatus: text('pre_schedule_status').notNull(),
    preDueAt: timestamp('pre_due_at', { withTimezone: true }).notNull(),
    preStability: doublePrecision('pre_stability').notNull(),
    preDifficulty: doublePrecision('pre_difficulty').notNull(),
    preScheduledDays: doublePrecision('pre_scheduled_days').notNull(),
    preLearningStep: integer('pre_learning_step').notNull(),
    preReps: integer('pre_reps').notNull(),
    preLapses: integer('pre_lapses').notNull(),
    preLastReviewAt: timestamp('pre_last_review_at', { withTimezone: true }),
    rolledBack: boolean('rolled_back').notNull().default(false),
  },
  (t) => [
    unique('review_log_attempt_uq').on(t.attemptId),
    index('review_log_card_idx').on(t.cardId, t.reviewTime, t.id),
    check('review_log_rating_check', sql`${t.rating} IN (0, 1, 2, 3)`),
    check('review_log_manual_check', sql`(${t.rating} = 0) = (${t.attemptId} IS NULL)`),
  ],
)

/** Personal tables, truncated by the test reset endpoint (dictionary tables are never touched). */
export const PERSONAL_TABLES = [
  'app_settings',
  'user_word',
  'practice_translation',
  'reading_session',
  'word_occurrence',
  'card',
  'review_log',
] as const
