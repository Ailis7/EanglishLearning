import type { LearningState, Lifecycle, WordListSort } from '@el/contracts'
import { compactKey, normalizeKey } from '../normalize/normalize.js'

// BR-VOC: pure vocabulary rules. The server loads rows, calls these functions and persists the result.

export const MAX_WORD_CHARS = 80
export const MAX_WORD_WORDS = 8
export const MAX_TRANSLATION_CHARS = 120
/** BR-VOC-04: at most 4 translations per dictionary sense in the snapshot. */
export const SNAPSHOT_PER_SENSE = 4

const CYRILLIC = /\p{Script=Cyrillic}/u

function tidy(text: string): string {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

export interface PreparedWordText {
  text: string
  norm: string
  compact: string
  wordCount: number
}

export type WordTextResult =
  { ok: true; value: PreparedWordText } | { ok: false; reason: 'empty' | 'too_long' | 'too_many_words' }

/** BR-VOC-01, API_SPEC §9: display text, identity keys and word count of a user word. */
export function prepareWordText(raw: string): WordTextResult {
  const text = tidy(raw)
  const norm = normalizeKey(text, 'en')
  const compact = compactKey(text, 'en')
  if (compact === '') return { ok: false, reason: 'empty' }
  if (text.length > MAX_WORD_CHARS) return { ok: false, reason: 'too_long' }
  const wordCount = norm.split(' ').length
  if (wordCount > MAX_WORD_WORDS) return { ok: false, reason: 'too_many_words' }
  return { ok: true, value: { text, norm, compact, wordCount } }
}

export type TranslationTextResult =
  { ok: true; value: { text: string; norm: string } } | { ok: false; reason: 'empty' | 'too_long' }

/** Practice translation text (API_SPEC §9: ≤ 120 characters). The original is kept for display (BR-NORM-07). */
export function prepareTranslationText(raw: string): TranslationTextResult {
  const text = tidy(raw)
  const norm = normalizeKey(text, 'ru')
  if (norm === '') return { ok: false, reason: 'empty' }
  if (text.length > MAX_TRANSLATION_CHARS) return { ok: false, reason: 'too_long' }
  return { ok: true, value: { text, norm } }
}

export interface SnapshotEntry {
  pos: string
  senses: { gloss: string | null; hint: string | null; translations: { text: string }[] }[]
}

export interface SnapshotTranslation {
  text: string
  textNorm: string
  pos: string
  senseGloss: string | null
}

/**
 * BR-VOC-04: translation snapshot of the chosen headword's entries, limited to the selected parts of speech
 * (undefined = all; an empty list = none), at most 4 per sense, deduplicated by normalized text, in dictionary order.
 */
export function snapshotTranslations(
  entries: readonly SnapshotEntry[],
  posFilter?: readonly string[],
): SnapshotTranslation[] {
  const wanted = posFilter ? new Set(posFilter) : null
  const seen = new Set<string>()
  const out: SnapshotTranslation[] = []
  for (const entry of entries) {
    if (wanted && !wanted.has(entry.pos)) continue
    for (const sense of entry.senses) {
      let taken = 0
      for (const t of sense.translations) {
        if (taken >= SNAPSHOT_PER_SENSE) break
        const prepared = prepareTranslationText(t.text)
        if (!prepared.ok || seen.has(prepared.value.norm)) continue
        seen.add(prepared.value.norm)
        taken++
        out.push({
          text: prepared.value.text,
          textNorm: prepared.value.norm,
          pos: entry.pos,
          senseGloss: sense.gloss ?? sense.hint,
        })
      }
    }
  }
  return out
}

/** BR-VOC-06/07: lifecycle; "needs translation" is derived from having no active translation. */
export function deriveLifecycle(status: 'active' | 'suspended', activeTranslations: number): Lifecycle {
  if (status === 'suspended') return 'suspended'
  return activeTranslations > 0 ? 'active' : 'needs_translation'
}

export interface ListableWord {
  id: number
  textNorm: string
  textCompact: string
  lifecycle: Lifecycle
  learning: LearningState
  /** Normalized active translations (Russian search). */
  translationNorms: string[]
  nextDueAt: Date | null
  mistakes: number
  createdAt: Date
  text: string
}

export interface WordListQuery {
  search?: string | undefined
  lifecycle?: Lifecycle | undefined
  learning?: LearningState | undefined
  sort?: WordListSort | undefined
}

/** Vocabulary search (UI_SPEC §3): English text, or Russian translations when the query has Cyrillic letters. */
export function matchesSearch(word: ListableWord, search: string): boolean {
  if (CYRILLIC.test(search)) {
    const q = normalizeKey(search, 'ru')
    return q === '' || word.translationNorms.some((t) => t.includes(q))
  }
  const q = normalizeKey(search, 'en')
  if (q === '') return true
  const compact = compactKey(search, 'en')
  return word.textNorm.includes(q) || (compact !== '' && word.textCompact.includes(compact))
}

const byText = (a: ListableWord, b: ListableWord) => a.text.localeCompare(b.text, 'en') || a.id - b.id
const byCreatedDesc = (a: ListableWord, b: ListableWord) =>
  b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id

const COMPARATORS: Record<WordListSort, (a: ListableWord, b: ListableWord) => number> = {
  created_desc: byCreatedDesc,
  alpha: byText,
  // Words without a scheduled review (never reviewed) go last.
  due_asc: (a, b) => {
    if (a.nextDueAt === null || b.nextDueAt === null)
      return a.nextDueAt === b.nextDueAt ? byText(a, b) : a.nextDueAt === null ? 1 : -1
    return a.nextDueAt.getTime() - b.nextDueAt.getTime() || byText(a, b)
  },
  mistakes_desc: (a, b) => b.mistakes - a.mistakes || byText(a, b),
}

/** API_SPEC §5 GET /api/words: in-memory filtering and sorting (DATABASE.md §4, a few thousand words at most). */
export function filterAndSortWords<T extends ListableWord>(words: readonly T[], query: WordListQuery): T[] {
  const search = query.search?.trim() ?? ''
  const out = words.filter(
    (w) =>
      (query.lifecycle === undefined || w.lifecycle === query.lifecycle) &&
      (query.learning === undefined || w.learning === query.learning) &&
      (search === '' || matchesSearch(w, search)),
  )
  return out.sort(COMPARATORS[query.sort ?? 'created_desc'])
}
