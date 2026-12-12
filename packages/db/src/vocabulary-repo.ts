import type pg from 'pg'
import type { Queryable } from './dictionary-repo.js'

export type DbPool = pg.Pool
export type DbClient = pg.PoolClient

// Personal vocabulary queries (DATABASE.md §3–4). Plain SQL like the dictionary repository; no business rules here.

/** Runs `fn` in one transaction on a dedicated client (DATABASE.md §5). */
export async function withTransaction<T>(
  pool: pg.Pool,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw err
  } finally {
    client.release()
  }
}

export interface UserWordRow {
  id: number
  text: string
  textNorm: string
  textCompact: string
  wordCount: number
  status: 'active' | 'suspended'
  createdAt: Date
  updatedAt: Date
}

const WORD_COLUMNS = `id, text, text_norm AS "textNorm", text_compact AS "textCompact", word_count AS "wordCount",
  status, created_at AS "createdAt", updated_at AS "updatedAt"`

/** BR-VOC-01: inserts unless the compact key exists; returns null on conflict (the caller then reuses the word). */
export async function insertUserWord(
  db: Queryable,
  w: { text: string; norm: string; compact: string; wordCount: number; now: Date },
): Promise<UserWordRow | null> {
  const res = await db.query<UserWordRow>(
    `INSERT INTO user_word (text, text_norm, text_compact, word_count, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $5)
     ON CONFLICT (text_compact) DO NOTHING
     RETURNING ${WORD_COLUMNS}`,
    [w.text, w.norm, w.compact, w.wordCount, w.now],
  )
  return res.rows[0] ?? null
}

export async function findUserWordByCompact(db: Queryable, compact: string): Promise<UserWordRow | null> {
  const res = await db.query<UserWordRow>(`SELECT ${WORD_COLUMNS} FROM user_word WHERE text_compact = $1`, [
    compact,
  ])
  return res.rows[0] ?? null
}

/** Loads a word; `lock` takes a row lock so concurrent edits of one word serialize. */
export async function findUserWord(db: Queryable, id: number, lock = false): Promise<UserWordRow | null> {
  const res = await db.query<UserWordRow>(
    `SELECT ${WORD_COLUMNS} FROM user_word WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  )
  return res.rows[0] ?? null
}

export async function updateUserWord(
  db: Queryable,
  id: number,
  patch: { text?: { text: string; norm: string; compact: string; wordCount: number }; status?: string },
  now: Date,
): Promise<void> {
  const t = patch.text
  await db.query(
    `UPDATE user_word SET
       text = COALESCE($2, text), text_norm = COALESCE($3, text_norm), text_compact = COALESCE($4, text_compact),
       word_count = COALESCE($5, word_count), status = COALESCE($6, status), updated_at = $7
     WHERE id = $1`,
    [
      id,
      t?.text ?? null,
      t?.norm ?? null,
      t?.compact ?? null,
      t?.wordCount ?? null,
      patch.status ?? null,
      now,
    ],
  )
}

export async function touchUserWord(db: Queryable, id: number, now: Date): Promise<void> {
  await db.query('UPDATE user_word SET updated_at = $2 WHERE id = $1', [id, now])
}

/** BR-VOC-07: cascades to translations, occurrences, cards and review logs. */
export async function deleteUserWord(db: Queryable, id: number): Promise<boolean> {
  const res = await db.query('DELETE FROM user_word WHERE id = $1', [id])
  return (res.rowCount ?? 0) > 0
}

// ---------- practice translations ----------

export interface TranslationRow {
  id: number
  userWordId: number
  text: string
  textNorm: string
  pos: string | null
  senseGloss: string | null
  origin: 'dictionary' | 'user'
  isActive: boolean
  ordinal: number
}

const TRANSLATION_COLUMNS = `id, user_word_id AS "userWordId", text, text_norm AS "textNorm", pos,
  sense_gloss AS "senseGloss", origin, is_active AS "isActive", ordinal`

export async function listTranslations(db: Queryable, wordId: number): Promise<TranslationRow[]> {
  const res = await db.query<TranslationRow>(
    `SELECT ${TRANSLATION_COLUMNS} FROM practice_translation WHERE user_word_id = $1 ORDER BY ordinal, id`,
    [wordId],
  )
  return res.rows
}

export async function insertTranslations(
  db: Queryable,
  wordId: number,
  rows: { text: string; textNorm: string; pos: string | null; senseGloss: string | null; origin: string }[],
  firstOrdinal: number,
  now: Date,
): Promise<void> {
  if (rows.length === 0) return
  await db.query(
    `INSERT INTO practice_translation (user_word_id, text, text_norm, pos, sense_gloss, origin, ordinal, created_at)
     SELECT $1, t.text, t.text_norm, t.pos, t.sense_gloss, t.origin, $7 + t.n - 1, $8
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) WITH ORDINALITY
            AS t(text, text_norm, pos, sense_gloss, origin, n)`,
    [
      wordId,
      rows.map((r) => r.text),
      rows.map((r) => r.textNorm),
      rows.map((r) => r.pos),
      rows.map((r) => r.senseGloss),
      rows.map((r) => r.origin),
      firstOrdinal,
      now,
    ],
  )
}

export async function updateTranslation(
  db: Queryable,
  id: number,
  patch: { isActive?: boolean; text?: string; textNorm?: string },
): Promise<void> {
  await db.query(
    `UPDATE practice_translation SET is_active = COALESCE($2, is_active), text = COALESCE($3, text),
       text_norm = COALESCE($4, text_norm) WHERE id = $1`,
    [id, patch.isActive ?? null, patch.text ?? null, patch.textNorm ?? null],
  )
}

export async function deleteTranslation(db: Queryable, id: number): Promise<void> {
  await db.query('DELETE FROM practice_translation WHERE id = $1', [id])
}

/** Sets ordinals 0..n-1 in the given order; the ordinal constraint is deferred to commit. */
export async function setTranslationOrder(db: Queryable, wordId: number, ids: number[]): Promise<void> {
  await db.query(
    `UPDATE practice_translation p SET ordinal = o.n - 1
       FROM unnest($2::int[]) WITH ORDINALITY AS o(id, n)
      WHERE p.id = o.id AND p.user_word_id = $1`,
    [wordId, ids],
  )
}

// ---------- cards and review log ----------

export interface CardRow {
  id: number
  userWordId: number
  direction: 'ru_en' | 'en_ru'
  state: number
  scheduleStatus: 'new' | 'learning' | 'review'
  dueAt: Date
  stability: number
  difficulty: number
  scheduledDays: number
  learningStep: number
  reps: number
  lapses: number
  lastReviewAt: Date | null
}

export type CardFieldsRow = Omit<CardRow, 'id' | 'userWordId' | 'direction'>

const CARD_COLUMNS = `id, user_word_id AS "userWordId", direction, state, schedule_status AS "scheduleStatus",
  due_at AS "dueAt", stability, difficulty, scheduled_days AS "scheduledDays", learning_step AS "learningStep",
  reps, lapses, last_review_at AS "lastReviewAt"`

/** BR-VOC-09: inserts one card per direction (same transaction as the word). */
export async function insertCards(
  db: Queryable,
  wordId: number,
  directions: readonly ('ru_en' | 'en_ru')[],
  fields: CardFieldsRow,
  now: Date,
): Promise<CardRow[]> {
  const res = await db.query<CardRow>(
    `INSERT INTO card (user_word_id, direction, fsrs_model, state, schedule_status, due_at, stability, difficulty,
                       scheduled_days, learning_step, reps, lapses, last_review_at, updated_at)
     SELECT $1, d, 'FSRS-6', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13 FROM unnest($2::text[]) AS d
     RETURNING ${CARD_COLUMNS}`,
    [
      wordId,
      directions,
      fields.state,
      fields.scheduleStatus,
      fields.dueAt,
      fields.stability,
      fields.difficulty,
      fields.scheduledDays,
      fields.learningStep,
      fields.reps,
      fields.lapses,
      fields.lastReviewAt,
      now,
    ],
  )
  return res.rows
}

export async function listCards(db: Queryable, wordId: number, lock = false): Promise<CardRow[]> {
  const res = await db.query<CardRow>(
    `SELECT ${CARD_COLUMNS} FROM card WHERE user_word_id = $1 ORDER BY direction DESC${lock ? ' FOR UPDATE' : ''}`,
    [wordId],
  )
  return res.rows
}

export async function updateCardFields(
  db: Queryable,
  id: number,
  f: CardFieldsRow,
  now: Date,
): Promise<void> {
  await db.query(
    `UPDATE card SET state = $2, schedule_status = $3, due_at = $4, stability = $5, difficulty = $6,
       scheduled_days = $7, learning_step = $8, reps = $9, lapses = $10, last_review_at = $11, updated_at = $12
     WHERE id = $1`,
    [
      id,
      f.state,
      f.scheduleStatus,
      f.dueAt,
      f.stability,
      f.difficulty,
      f.scheduledDays,
      f.learningStep,
      f.reps,
      f.lapses,
      f.lastReviewAt,
      now,
    ],
  )
}

/** BR-FSRS-06: review-log row with the pre-review snapshot. `attemptId` null = manual (reset, rating 0). */
export async function insertReviewLog(
  db: Queryable,
  log: { cardId: number; attemptId: number | null; rating: number; reviewTime: Date; pre: CardFieldsRow },
): Promise<void> {
  const p = log.pre
  await db.query(
    `INSERT INTO review_log (card_id, attempt_id, rating, review_time, pre_state, pre_schedule_status, pre_due_at,
       pre_stability, pre_difficulty, pre_scheduled_days, pre_learning_step, pre_reps, pre_lapses, pre_last_review_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      log.cardId,
      log.attemptId,
      log.rating,
      log.reviewTime,
      p.state,
      p.scheduleStatus,
      p.dueAt,
      p.stability,
      p.difficulty,
      p.scheduledDays,
      p.learningStep,
      p.reps,
      p.lapses,
      p.lastReviewAt,
    ],
  )
}

// ---------- reading sessions and occurrences ----------

export interface ReadingSessionRow {
  id: number
  pdfFingerprint: string
  fileName: string
  pageCount: number
}

const READING_SESSION_COLUMNS = `id, pdf_fingerprint AS "pdfFingerprint", file_name AS "fileName", page_count AS "pageCount"`

export async function findReadingSession(db: Queryable, id: number): Promise<ReadingSessionRow | null> {
  const res = await db.query<ReadingSessionRow>(
    `SELECT ${READING_SESSION_COLUMNS} FROM reading_session WHERE id = $1`,
    [id],
  )
  return res.rows[0] ?? null
}

/** BR-OCC-03: a reading session stores metadata of an opened PDF, never the file. */
export async function insertReadingSession(
  db: Queryable,
  s: { pdfFingerprint: string; fileName: string; pageCount: number; fileSize: number; now: Date },
): Promise<ReadingSessionRow> {
  const res = await db.query<ReadingSessionRow>(
    `INSERT INTO reading_session (pdf_fingerprint, file_name, page_count, file_size, opened_at)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${READING_SESSION_COLUMNS}`,
    [s.pdfFingerprint, s.fileName, s.pageCount, s.fileSize, s.now],
  )
  const row = res.rows[0]
  if (!row) throw new Error('INSERT reading_session returned no row')
  return row
}

/** BR-OCC-04: words with an occurrence in a PDF with this fingerprint. */
export async function countWordsInDocument(db: Queryable, pdfFingerprint: string): Promise<number> {
  const res = await db.query<{ n: string }>(
    'SELECT count(DISTINCT user_word_id) AS n FROM word_occurrence WHERE pdf_fingerprint = $1',
    [pdfFingerprint],
  )
  return Number(res.rows[0]?.n ?? 0)
}

/** BR-OCC-01/02: stored once per (word, fingerprint, page, sentence); returns false when it already existed. */
export async function insertOccurrence(
  db: Queryable,
  o: {
    userWordId: number
    session: ReadingSessionRow
    pageNumber: number
    selectedText: string
    contextSentence: string
    contextKey: string
    selectionStart: number
    selectionEnd: number
    now: Date
  },
): Promise<boolean> {
  const res = await db.query(
    `INSERT INTO word_occurrence (user_word_id, reading_session_id, pdf_fingerprint, file_name, page_number,
       selected_text, context_sentence, context_hash, selection_start, selection_end, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, md5($8)::uuid, $9, $10, $11)
     ON CONFLICT (user_word_id, pdf_fingerprint, page_number, context_hash) DO NOTHING`,
    [
      o.userWordId,
      o.session.id,
      o.session.pdfFingerprint,
      o.session.fileName,
      o.pageNumber,
      o.selectedText,
      o.contextSentence,
      o.contextKey,
      o.selectionStart,
      o.selectionEnd,
      o.now,
    ],
  )
  return (res.rowCount ?? 0) > 0
}

export interface OccurrenceRow {
  id: number
  fileName: string
  pageNumber: number
  selectedText: string
  contextSentence: string
  selectionStart: number
  selectionEnd: number
  createdAt: Date
}

/** Newest first. */
export async function listOccurrences(
  db: Queryable,
  wordId: number,
  limit: number,
  offset: number,
): Promise<{ items: OccurrenceRow[]; total: number }> {
  const res = await db.query<OccurrenceRow & { total: string }>(
    `SELECT id, file_name AS "fileName", page_number AS "pageNumber", selected_text AS "selectedText",
            context_sentence AS "contextSentence", selection_start AS "selectionStart",
            selection_end AS "selectionEnd", created_at AS "createdAt", count(*) OVER () AS total
       FROM word_occurrence WHERE user_word_id = $1
      ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    [wordId, limit, offset],
  )
  let total = Number(res.rows[0]?.total ?? 0)
  if (res.rows.length === 0 && offset > 0) {
    const c = await db.query<{ n: string }>(
      'SELECT count(*) AS n FROM word_occurrence WHERE user_word_id = $1',
      [wordId],
    )
    total = Number(c.rows[0]?.n ?? 0)
  }
  return { items: res.rows.map(({ total: _t, ...r }) => r), total }
}

// ---------- list and lookup ----------

export interface WordSummaryRow {
  id: number
  text: string
  textNorm: string
  textCompact: string
  status: 'active' | 'suspended'
  createdAt: Date
  /** Active translations in the user's order. */
  translations: { text: string; textNorm: string }[]
  cards: (Omit<CardRow, 'dueAt' | 'lastReviewAt' | 'userWordId'> & {
    dueAt: string
    lastReviewAt: string | null
  })[]
}

/**
 * All words with their active translations and cards, for in-memory filtering (DATABASE.md §4). `pdfFingerprint`
 * keeps only words with an occurrence in that PDF; `compacts` only words with those compact keys.
 */
export async function listWordSummaries(
  db: Queryable,
  filter: { pdfFingerprint?: string; compacts?: string[] } = {},
): Promise<WordSummaryRow[]> {
  const res = await db.query<WordSummaryRow>(
    `SELECT w.id, w.text, w.text_norm AS "textNorm", w.text_compact AS "textCompact", w.status,
            w.created_at AS "createdAt",
            COALESCE((SELECT json_agg(json_build_object('text', t.text, 'textNorm', t.text_norm)
                                      ORDER BY t.ordinal, t.id)
                        FROM practice_translation t WHERE t.user_word_id = w.id AND t.is_active), '[]') AS translations,
            COALESCE((SELECT json_agg(json_build_object(
                        'id', c.id, 'direction', c.direction, 'state', c.state, 'scheduleStatus', c.schedule_status,
                        'dueAt', c.due_at, 'stability', c.stability, 'difficulty', c.difficulty,
                        'scheduledDays', c.scheduled_days, 'learningStep', c.learning_step, 'reps', c.reps,
                        'lapses', c.lapses, 'lastReviewAt', c.last_review_at))
                        FROM card c WHERE c.user_word_id = w.id), '[]') AS cards
       FROM user_word w
      WHERE ($1::text IS NULL OR EXISTS (
              SELECT 1 FROM word_occurrence o WHERE o.user_word_id = w.id AND o.pdf_fingerprint = $1))
        AND ($2::text[] IS NULL OR w.text_compact = ANY($2))`,
    [filter.pdfFingerprint ?? null, filter.compacts ?? null],
  )
  return res.rows
}
