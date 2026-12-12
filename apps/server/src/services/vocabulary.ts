import type {
  AddOccurrenceResponse,
  AddWordBody,
  AddWordResponse,
  LookupResponse,
  OccurrenceInput,
  OccurrenceList,
  PatchWordBody,
  WordCard,
  WordDetail,
  WordListQuery,
  WordListResponse,
} from '@el/contracts'
import {
  compactKey,
  deriveLifecycle,
  filterAndSortWords,
  forgetCard,
  learningState,
  newCard,
  normalizeKey,
  prepareTranslationText,
  prepareWordText,
  retrievability,
  snapshotTranslations,
  type CardFields,
  type ListableWord,
  type Scheduler,
  type SnapshotEntry,
} from '@el/core'
import {
  deleteTranslation,
  deleteUserWord,
  findEntriesByNorms,
  findReadingSession,
  findUserWord,
  findUserWordByCompact,
  insertCards,
  insertOccurrence,
  insertReviewLog,
  insertTranslations,
  insertUserWord,
  listCards,
  listOccurrences,
  listTranslations,
  listWordSummaries,
  loadSenses,
  setTranslationOrder,
  touchUserWord,
  updateCardFields,
  updateTranslation,
  updateUserWord,
  withTransaction,
  type CardRow,
  type DbClient,
  type DbPool,
  type Queryable,
  type TranslationRow,
  type UserWordRow,
  type WordSummaryRow,
} from '@el/db'
import { ApiError } from '../problem.js'

/** Dependencies of the vocabulary use cases (ARCHITECTURE §4: services orchestrate repositories and core). */
export interface VocabularyDeps {
  pool: DbPool
  scheduler: Scheduler
  now: () => Date
}

const DIRECTIONS = ['ru_en', 'en_ru'] as const
const CARD_STATE_NAMES = ['new', 'learning', 'review', 'relearning'] as const
const PREVIEW_TRANSLATIONS = 3
const DETAIL_OCCURRENCES = 20

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found', 'Word not found')
const invalid = (detail: string) => new ApiError(400, 'VALIDATION_ERROR', 'Validation failed', detail)
const conflict = (detail: string) => new ApiError(409, 'CONFLICT', 'Conflict', detail)

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505'
}

function wordText(raw: string) {
  const r = prepareWordText(raw)
  if (r.ok) return r.value
  throw invalid(
    r.reason === 'empty'
      ? 'The word is empty'
      : r.reason === 'too_long'
        ? 'At most 80 characters'
        : 'At most 8 words',
  )
}

function translationText(raw: string) {
  const r = prepareTranslationText(raw)
  if (r.ok) return r.value
  throw invalid(
    r.reason === 'empty' ? 'The translation is empty' : 'A translation has at most 120 characters',
  )
}

/** BR-VOC-04: dictionary entries of exactly the chosen headword (no lemma expansion), shaped for the snapshot. */
async function dictionarySnapshot(db: Queryable, selection: NonNullable<AddWordBody['dictionarySelection']>) {
  const rows = (await findEntriesByNorms(db, [normalizeKey(selection.headword, 'en')])).filter(
    (r) => r.headword === selection.headword,
  )
  const senses = await loadSenses(
    db,
    rows.map((r) => r.id),
  )
  const entries: SnapshotEntry[] = rows.map((r) => ({
    pos: r.pos,
    senses: senses
      .filter((s) => s.entryId === r.id)
      .map((s) => ({
        gloss: s.gloss,
        hint: s.gloss === null ? (s.translations[0]?.hint ?? null) : null,
        translations: s.translations,
      })),
  }))
  return snapshotTranslations(entries, selection.pos)
}

async function addOccurrence(db: Queryable, wordId: number, o: OccurrenceInput, now: Date): Promise<boolean> {
  const session = await findReadingSession(db, o.readingSessionId)
  if (session === null) throw new ApiError(404, 'NOT_FOUND', 'Not found', 'Reading session not found')
  if (o.pageNumber > session.pageCount) throw invalid(`The PDF has ${session.pageCount} pages`)
  return insertOccurrence(db, {
    userWordId: wordId,
    session,
    pageNumber: o.pageNumber,
    selectedText: o.selectedText,
    contextSentence: o.contextSentence,
    // DATABASE.md word_occurrence.context_hash = md5(normalized sentence).
    contextKey: normalizeKey(o.contextSentence, 'en'),
    selectionStart: o.selectionStart,
    selectionEnd: o.selectionEnd,
    now,
  })
}

/**
 * BR-VOC-05: adds user translations, skipping ones the word already has and re-activating deactivated ones.
 * Returns true when something changed.
 */
async function mergeUserTranslations(
  db: Queryable,
  wordId: number,
  existing: TranslationRow[],
  incoming: { text: string; norm: string }[],
  now: Date,
): Promise<boolean> {
  const byNorm = new Map(existing.map((t) => [t.textNorm, t]))
  const fresh: { text: string; textNorm: string; pos: null; senseGloss: null; origin: 'user' }[] = []
  let changed = false
  for (const t of incoming) {
    const found = byNorm.get(t.norm)
    if (found) {
      if (!found.isActive) {
        await updateTranslation(db, found.id, { isActive: true })
        found.isActive = true
        changed = true
      }
      continue
    }
    const row = { text: t.text, textNorm: t.norm, pos: null, senseGloss: null, origin: 'user' as const }
    byNorm.set(t.norm, { ...row, id: 0, userWordId: wordId, isActive: true, ordinal: 0 })
    fresh.push(row)
  }
  if (fresh.length > 0) {
    await insertTranslations(db, wordId, fresh, nextOrdinal(existing), now)
    changed = true
  }
  return changed
}

function nextOrdinal(rows: TranslationRow[]): number {
  return rows.reduce((max, t) => Math.max(max, t.ordinal + 1), 0)
}

/** POST /api/words (BR-VOC-01..10): add a word with two New cards and a translation snapshot, or reuse it. */
export async function addWord(deps: VocabularyDeps, body: AddWordBody): Promise<AddWordResponse> {
  const text = wordText(body.text)
  // BR-VOC-03: the saved text is the chosen headword, so the snapshot cannot belong to another word.
  if (body.dictionarySelection && compactKey(body.dictionarySelection.headword, 'en') !== text.compact)
    throw invalid('dictionarySelection.headword must be the saved word')
  const userTranslations = (body.translations ?? []).map((t) => translationText(t.text))
  const now = deps.now()
  const snapshot = body.dictionarySelection
    ? await dictionarySnapshot(deps.pool, body.dictionarySelection)
    : []

  const outcome = await withTransaction(deps.pool, async (tx) => {
    const inserted = await insertUserWord(tx, { ...text, now })
    if (inserted !== null) {
      // BR-VOC-09 / BR-FSRS-05: both cards in the same transaction. New-card fields do not depend on the id
      // (ts-fsrs uses the id only as the fuzz seed when a card is reviewed; unit-tested), so the cards are
      // inserted with their final values in one statement.
      await insertCards(tx, inserted.id, DIRECTIONS, newCard(deps.scheduler, { now, cardId: 0 }), now)
      const dictionaryRows = snapshot.map((t) => ({ ...t, origin: 'dictionary' }))
      await insertTranslations(tx, inserted.id, dictionaryRows, 0, now)
      const existing = await listTranslations(tx, inserted.id)
      await mergeUserTranslations(tx, inserted.id, existing, userTranslations, now)
      if (body.occurrence) await addOccurrence(tx, inserted.id, body.occurrence, now)
      return { id: inserted.id, created: true as const, occurrenceAdded: body.occurrence !== undefined }
    }
    // BR-VOC-02: reuse. The INSERT above waited for any concurrent insert of the same key, so the row is visible.
    const found = await findUserWordByCompact(tx, text.compact)
    if (found === null) throw new Error('user_word conflict without a visible row')
    // The word may have been deleted between the conflict and the lock; the client can simply retry.
    if ((await findUserWord(tx, found.id, true)) === null)
      throw conflict('The word was changed at the same time; please try again')
    const existing = await listTranslations(tx, found.id)
    const changed = await mergeUserTranslations(tx, found.id, existing, userTranslations, now)
    const occurrenceAdded = body.occurrence ? await addOccurrence(tx, found.id, body.occurrence, now) : false
    if (changed) await touchUserWord(tx, found.id, now)
    return { id: found.id, created: false as const, occurrenceAdded }
  })

  const word = await getWordDetail(deps, outcome.id)
  return outcome.created
    ? { word, created: true }
    : { word, created: false, occurrenceAdded: outcome.occurrenceAdded }
}

/** POST /api/words/:id/occurrences (BR-OCC-01/02): attaches an occurrence to an existing word, idempotently. */
export async function addWordOccurrence(
  deps: VocabularyDeps,
  id: number,
  occurrence: OccurrenceInput,
): Promise<AddOccurrenceResponse> {
  const now = deps.now()
  const occurrenceAdded = await withTransaction(deps.pool, async (tx) => {
    if ((await findUserWord(tx, id, true)) === null) throw notFound()
    return addOccurrence(tx, id, occurrence, now)
  })
  return { word: await getWordDetail(deps, id), occurrenceAdded }
}

function toCardFields(row: Omit<CardRow, 'id' | 'userWordId' | 'direction'>): CardFields {
  return {
    state: row.state,
    scheduleStatus: row.scheduleStatus,
    dueAt: row.dueAt,
    stability: row.stability,
    difficulty: row.difficulty,
    scheduledDays: row.scheduledDays,
    learningStep: row.learningStep,
    reps: row.reps,
    lapses: row.lapses,
    lastReviewAt: row.lastReviewAt,
  }
}

function summaryCards(row: WordSummaryRow): (CardFields & { direction: string })[] {
  return row.cards.map((c) => ({
    ...toCardFields({
      ...c,
      dueAt: new Date(c.dueAt),
      lastReviewAt: c.lastReviewAt ? new Date(c.lastReviewAt) : null,
    }),
    direction: c.direction,
  }))
}

function wordLearning(scheduler: Scheduler, cards: (CardFields & { direction: string })[], now: Date) {
  const ruEn = cards.find((c) => c.direction === 'ru_en')
  // Every word has both cards (BR-VOC-09); a missing card would be a bug, shown as "new" rather than failing.
  return ruEn ? learningState(scheduler, ruEn, now) : 'new'
}

/** Earliest due date among reviewed cards; null while both cards are New. */
function nextDue(cards: CardFields[]): Date | null {
  let best: Date | null = null
  for (const c of cards) if (c.state !== 0 && (best === null || c.dueAt < best)) best = c.dueAt
  return best
}

/** GET /api/words (API_SPEC §5). */
export async function listWords(
  deps: VocabularyDeps,
  query: {
    search?: string | undefined
    lifecycle?: WordListQuery['lifecycle']
    learning?: WordListQuery['learning']
    pdfFingerprint?: string | undefined
    sort: NonNullable<WordListQuery['sort']>
    limit: number
    offset: number
  },
): Promise<WordListResponse> {
  const now = deps.now()
  const rows = await listWordSummaries(
    deps.pool,
    query.pdfFingerprint === undefined ? {} : { pdfFingerprint: query.pdfFingerprint },
  )
  const words = rows.map((r) => {
    const cards = summaryCards(r)
    return {
      id: r.id,
      text: r.text,
      textNorm: r.textNorm,
      textCompact: r.textCompact,
      lifecycle: deriveLifecycle(r.status, r.translations.length),
      learning: wordLearning(deps.scheduler, cards, now),
      translationNorms: r.translations.map((t) => t.textNorm),
      translationsPreview: r.translations.slice(0, PREVIEW_TRANSLATIONS).map((t) => t.text),
      nextDueAt: nextDue(cards),
      // Attempts arrive with practice sessions (Phase 5).
      mistakes: 0,
      createdAt: new Date(r.createdAt),
    } satisfies ListableWord & { translationsPreview: string[] }
  })
  const sorted = filterAndSortWords(words, query)
  return {
    total: sorted.length,
    items: sorted.slice(query.offset, query.offset + query.limit).map((w) => ({
      id: w.id,
      text: w.text,
      lifecycle: w.lifecycle,
      learning: w.learning,
      translationsPreview: w.translationsPreview,
      nextDueAt: w.nextDueAt?.toISOString() ?? null,
      mistakes: w.mistakes,
      createdAt: w.createdAt.toISOString(),
    })),
  }
}

/** BR-DICT-04: the saved word for a lookup, matched by compact keys (in the caller's priority order). */
export async function findLookupUserWord(
  deps: VocabularyDeps,
  compactKeys: string[],
): Promise<LookupResponse['userWord']> {
  if (compactKeys.length === 0) return null
  const rows = await listWordSummaries(deps.pool, { compacts: compactKeys })
  const row = compactKeys.map((k) => rows.find((r) => r.textCompact === k)).find((r) => r !== undefined)
  if (!row) return null
  return {
    id: row.id,
    text: row.text,
    lifecycle: deriveLifecycle(row.status, row.translations.length),
    learning: wordLearning(deps.scheduler, summaryCards(row), deps.now()),
    translations: row.translations.map((t) => t.text),
  }
}

async function wordIpa(db: Queryable, word: UserWordRow): Promise<string | null> {
  const rows = await findEntriesByNorms(db, [word.textNorm])
  const exact = rows.filter((r) => r.headword === word.text)
  for (const r of [...exact, ...rows]) if (r.ipa.length > 0) return r.ipa[0] ?? null
  return null
}

function cardView(scheduler: Scheduler, row: CardRow, now: Date): WordCard {
  const fields = toCardFields(row)
  return {
    direction: row.direction,
    state: CARD_STATE_NAMES[row.state] ?? 'new',
    dueAt: row.dueAt.toISOString(),
    stability: row.stability,
    retrievability: retrievability(scheduler, fields, now),
    reps: row.reps,
    lapses: row.lapses,
    lastReviewAt: row.lastReviewAt?.toISOString() ?? null,
  }
}

function occurrenceView(list: Awaited<ReturnType<typeof listOccurrences>>): OccurrenceList {
  return {
    total: list.total,
    items: list.items.map((o) => ({ ...o, createdAt: o.createdAt.toISOString() })),
  }
}

/** GET /api/words/:id (API_SPEC §5, BR-STAT-05). */
export async function getWordDetail(deps: VocabularyDeps, id: number): Promise<WordDetail> {
  const db = deps.pool
  const word = await findUserWord(db, id)
  if (word === null) throw notFound()
  const now = deps.now()
  const [translations, cards, occurrences, ipa] = await Promise.all([
    listTranslations(db, id),
    listCards(db, id),
    listOccurrences(db, id, DETAIL_OCCURRENCES, 0),
    wordIpa(db, word),
  ])
  const cardFields = cards.map((c) => ({ ...toCardFields(c), direction: c.direction }))
  return {
    id: word.id,
    text: word.text,
    lifecycle: deriveLifecycle(word.status, translations.filter((t) => t.isActive).length),
    learning: wordLearning(deps.scheduler, cardFields, now),
    ipa,
    translations: translations.map((t) => ({
      id: t.id,
      text: t.text,
      pos: t.pos,
      senseGloss: t.senseGloss,
      origin: t.origin,
      isActive: t.isActive,
      ordinal: t.ordinal,
    })),
    cards: cards.map((c) => cardView(deps.scheduler, c, now)),
    occurrences: occurrenceView(occurrences),
    // Attempts arrive with practice sessions (Phase 5).
    stats: { attempts: 0, mistakes: 0, lastAttemptAt: null },
    createdAt: word.createdAt.toISOString(),
    updatedAt: word.updatedAt.toISOString(),
  }
}

export async function getOccurrences(
  deps: VocabularyDeps,
  id: number,
  limit: number,
  offset: number,
): Promise<OccurrenceList> {
  if ((await findUserWord(deps.pool, id)) === null) throw notFound()
  return occurrenceView(await listOccurrences(deps.pool, id, limit, offset))
}

/** Runs a word mutation in a transaction holding the word's row lock, then returns the fresh detail. */
async function mutateWord(
  deps: VocabularyDeps,
  id: number,
  fn: (tx: DbClient, word: UserWordRow, now: Date) => Promise<void>,
): Promise<WordDetail> {
  const now = deps.now()
  try {
    await withTransaction(deps.pool, async (tx) => {
      const word = await findUserWord(tx, id, true)
      if (word === null) throw notFound()
      await fn(tx, word, now)
      await touchUserWord(tx, id, now)
    })
  } catch (err) {
    // A concurrent change can still hit a unique constraint after our checks (e.g. two renames at once).
    if (isUniqueViolation(err)) throw conflict('This change collides with existing data')
    throw err
  }
  return getWordDetail(deps, id)
}

/** PATCH /api/words/:id (BR-VOC-07, BR-VOC-11). Active-session effects (BR-VOC-12) arrive with Phase 5. */
export async function patchWord(deps: VocabularyDeps, id: number, body: PatchWordBody): Promise<WordDetail> {
  const text = body.text === undefined ? undefined : wordText(body.text)
  return mutateWord(deps, id, async (tx, word, now) => {
    if (text && text.compact !== word.textCompact) {
      const other = await findUserWordByCompact(tx, text.compact)
      if (other !== null && other.id !== id) throw conflict(`"${other.text}" is already in your vocabulary`)
    }
    await updateUserWord(
      tx,
      id,
      { ...(text ? { text } : {}), ...(body.lifecycle ? { status: body.lifecycle } : {}) },
      now,
    )
  })
}

/** DELETE /api/words/:id (BR-VOC-07): permanent, cascades to everything of the word. */
export async function removeWord(deps: VocabularyDeps, id: number): Promise<void> {
  if (!(await deleteUserWord(deps.pool, id))) throw notFound()
}

/** POST /api/words/:id/reset (BR-VOC-08): both cards back to New, a manual review-log row per card. */
export async function resetWord(deps: VocabularyDeps, id: number): Promise<WordDetail> {
  return mutateWord(deps, id, async (tx, _word, now) => {
    for (const c of await listCards(tx, id, true)) {
      const pre = toCardFields(c)
      const reset = forgetCard(deps.scheduler, pre, { now, cardId: c.id })
      await insertReviewLog(tx, { cardId: c.id, attemptId: null, rating: 0, reviewTime: now, pre })
      await updateCardFields(tx, c.id, reset, now)
    }
  })
}

/** POST /api/words/:id/translations (BR-VOC-05): re-activates a deactivated one; 409 for an active duplicate. */
export async function addTranslation(deps: VocabularyDeps, id: number, raw: string): Promise<WordDetail> {
  const t = translationText(raw)
  return mutateWord(deps, id, async (tx, _word, now) => {
    const existing = await listTranslations(tx, id)
    const same = existing.find((e) => e.textNorm === t.norm)
    if (same?.isActive) throw conflict(`"${same.text}" is already a translation of this word`)
    await mergeUserTranslations(tx, id, existing, [t], now)
  })
}

async function translationOf(tx: Queryable, wordId: number, tid: number): Promise<TranslationRow[]> {
  const rows = await listTranslations(tx, wordId)
  if (!rows.some((r) => r.id === tid))
    throw new ApiError(404, 'NOT_FOUND', 'Not found', 'Translation not found')
  return rows
}

/** PATCH /api/words/:id/translations/:tid (BR-VOC-05): (de)activate any; edit the text of own translations. */
export async function patchTranslation(
  deps: VocabularyDeps,
  id: number,
  tid: number,
  body: { isActive?: boolean | undefined; text?: string | undefined },
): Promise<WordDetail> {
  const text = body.text === undefined ? undefined : translationText(body.text)
  return mutateWord(deps, id, async (tx) => {
    const rows = await translationOf(tx, id, tid)
    const row = rows.find((r) => r.id === tid)!
    if (text) {
      if (row.origin !== 'user') throw invalid('Only your own translations can be edited')
      const other = rows.find((r) => r.id !== tid && r.textNorm === text.norm)
      if (other) throw conflict(`"${other.text}" is already a translation of this word`)
    }
    await updateTranslation(tx, tid, {
      ...(body.isActive === undefined ? {} : { isActive: body.isActive }),
      ...(text ? { text: text.text, textNorm: text.norm } : {}),
    })
  })
}

/** DELETE /api/words/:id/translations/:tid: own translations only (dictionary ones can be deactivated). */
export async function removeTranslation(deps: VocabularyDeps, id: number, tid: number): Promise<WordDetail> {
  return mutateWord(deps, id, async (tx) => {
    const row = (await translationOf(tx, id, tid)).find((r) => r.id === tid)!
    if (row.origin !== 'user') throw invalid('Dictionary translations can only be deactivated')
    await deleteTranslation(tx, tid)
  })
}

/** PUT /api/words/:id/translations/order: the full order of the word's translations, in one transaction. */
export async function reorderTranslations(
  deps: VocabularyDeps,
  id: number,
  ids: number[],
): Promise<WordDetail> {
  return mutateWord(deps, id, async (tx) => {
    const rows = await listTranslations(tx, id)
    const given = new Set(ids)
    if (given.size !== ids.length || ids.length !== rows.length || rows.some((r) => !given.has(r.id)))
      throw invalid('ids must list every translation of the word exactly once')
    await setTranslationOrder(tx, id, ids)
  })
}
