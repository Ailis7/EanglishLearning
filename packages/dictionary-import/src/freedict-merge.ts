import { assignLabels } from './kaikki-en.js'
import { translationDedupKey, type FreeDictEntry } from './freedict.js'

// DATABASE.md §2: FreeDict translations are merged into the Kaikki sense with the same (headword_norm, pos) and the
// best-matching sense label; FreeDict headwords without a Kaikki entry get their own entry. Pure: the importer loads
// the candidate senses and applies the returned actions.

/** A sense of an already loaded entry (Kaikki, or created earlier by the merge). */
export interface CandidateSense {
  id: number
  entryId: number
  gloss: string | null
  /** Lower-cased translation-table labels already on this sense. */
  hints: Set<string>
  /** translationDedupKey of the translations already on this sense. */
  keys: Set<string>
}
export interface CandidateEntry {
  id: number
  pos: string
  senses: CandidateSense[]
}

export type MergeAction =
  | { kind: 'add'; senseId: number; text: string; textNorm: string; hint: string | null }
  | { kind: 'new-sense'; entryId: number; label: string; translations: { text: string; textNorm: string }[] }
  | { kind: 'new-entry'; entry: FreeDictEntry }

// FreeDict marks most phrases as phraseologicalUnit/proverb, Kaikki as verb, noun, phrase, idiom, prep_phrase …
const LOOSE_POS = new Set(['phrase', 'proverb'])

/** Entries the FreeDict entry merges into: same normalized headword and part of speech. */
export function pickCandidates(fd: FreeDictEntry, sameHeadword: CandidateEntry[]): CandidateEntry[] {
  if (fd.pos === null) return sameHeadword
  const samePos = sameHeadword.filter((e) => e.pos === fd.pos)
  if (samePos.length > 0 || !LOOSE_POS.has(fd.pos)) return samePos
  return sameHeadword
}

/**
 * `candidates` are the entries to merge into (pickCandidates); `sameHeadword` are all entries with the headword, used
 * for deduplication.
 */
export function mergeFreeDictEntry(
  fd: FreeDictEntry,
  candidates: CandidateEntry[],
  sameHeadword: CandidateEntry[] = candidates,
): MergeAction[] {
  // Deduplicated per headword (all parts of speech), not per sense: WikDict repeats a headword's general translation
  // under many senses (`color` → цвет under the verb sense "become red through increased blood flow"), and Kaikki
  // already places the ones it has.
  const known = new Set(sameHeadword.flatMap((e) => e.senses.flatMap((s) => [...s.keys])))
  if (candidates.length === 0) {
    // Kaikki has the headword under another part of speech: WikDict's part of speech is then usually wrong
    // (`distant` as a noun, `embedded` as a verb), so no second entry is created.
    if (sameHeadword.length > 0) return []
    const senses = fd.senses
      .map((s) => ({
        ...s,
        translations: s.translations.filter((t) => {
          const key = translationDedupKey(t.text)
          if (known.has(key)) return false
          known.add(key)
          return true
        }),
      }))
      .filter((s) => s.translations.length > 0)
    return senses.length === 0 ? [] : [{ kind: 'new-entry', entry: { ...fd, senses } }]
  }
  const senses = candidates.flatMap((e) => e.senses)
  const glossed = senses.filter((s) => s.gloss !== null)
  const actions: MergeAction[] = []
  for (const fs of fd.senses) {
    const label = fs.label
    let target: CandidateSense | undefined
    if (label !== null) {
      const lower = label.toLowerCase()
      // Same Wiktionary translation table: Kaikki stored the same label on its translations.
      target = senses.find((s) => s.hints.has(lower))
      if (target === undefined && glossed.length > 0) {
        const [i] = assignLabels(
          glossed.map((s) => s.gloss ?? ''),
          [label],
        )
        if (i !== undefined && i >= 0) target = glossed[i]
      }
    } else {
      target = senses.find((s) => s.keys.size > 0) ?? senses[0]
    }
    const fresh = fs.translations.filter((t) => !known.has(translationDedupKey(t.text)))
    for (const t of fresh) known.add(translationDedupKey(t.text))
    if (target === undefined) {
      if (fresh.length > 0)
        actions.push({
          kind: 'new-sense',
          entryId: (candidates[0] as CandidateEntry).id,
          label: label as string,
          translations: fresh,
        })
      continue
    }
    for (const t of fresh) {
      target.keys.add(translationDedupKey(t.text))
      actions.push({ kind: 'add', senseId: target.id, text: t.text, textNorm: t.textNorm, hint: label })
    }
  }
  return actions
}
