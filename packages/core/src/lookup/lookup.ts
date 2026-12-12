import { compactKey, normalizeKey } from '../normalize/normalize.js'

// BR-DICT-02: selections longer than this are not looked up.
export const MAX_LOOKUP_CHARS = 80
export const MAX_LOOKUP_WORDS = 8
// BR-DICT-03 step 3.
export const MAX_PHRASE_CANDIDATES = 64

export interface PreparedLookup {
  kind: 'ok'
  /** Trimmed original text (case kept). */
  query: string
  /** `normalizeKey(query)` */
  norm: string
  /** Normalized keys to try: the query and, for a trailing possessive, the query without it. */
  keys: string[]
  /** Compact keys of `keys`. */
  compacts: string[]
  tokens: string[]
  /** The selection starts with an upper-case letter (proper-noun ranking, BR-DICT-03 step 1). */
  capitalized: boolean
}

export type LookupPreparation = PreparedLookup | { kind: 'empty' } | { kind: 'too_long' }

/** BR-DICT-02/03: validates and normalizes a lookup query. */
export function prepareLookup(raw: string): LookupPreparation {
  const query = raw.trim()
  const norm = normalizeKey(query, 'en')
  if (norm === '' || !/\p{Script=Latin}/u.test(norm)) return { kind: 'empty' }
  const tokens = norm.split(' ')
  if (query.length > MAX_LOOKUP_CHARS || tokens.length > MAX_LOOKUP_WORDS) return { kind: 'too_long' }
  const keys = [norm]
  // A trailing possessive ('s / s') is also tried without it: "teacher's" → "teacher", "students'" → "students".
  if (/\p{L}'s$/u.test(norm)) keys.push(norm.slice(0, -2))
  else if (/\p{L}s'$/u.test(norm)) keys.push(norm.slice(0, -1))
  return {
    kind: 'ok',
    query,
    norm,
    keys,
    compacts: [...new Set(keys.map((k) => compactKey(k)))],
    tokens,
    capitalized: /^\P{L}*\p{Lu}/u.test(query),
  }
}

/**
 * BR-DICT-03 step 3: replaces tokens by their lemmas. Candidates are ordered by fewest substitutions, then
 * left-to-right (earlier positions first), then by the order of the lemma options; at most `cap` are returned.
 * The unchanged phrase is not a candidate (it was already tried as an exact match).
 */
export function phraseLemmaCandidates(
  tokens: readonly string[],
  lemmasOf: (token: string) => readonly string[],
  cap: number = MAX_PHRASE_CANDIDATES,
): string[] {
  const options = tokens.map((t) => [...new Set(lemmasOf(t))].filter((l) => l !== t))
  const substitutable = options.flatMap((o, i) => (o.length > 0 ? [i] : []))
  const out: string[] = []
  const seen = new Set<string>()

  const emit = (positions: number[]): boolean => {
    // Cartesian product over the lemma options of the chosen positions, in option order.
    const walk = (k: number, current: string[]): boolean => {
      if (k === positions.length) {
        const phrase = current.join(' ')
        if (!seen.has(phrase)) {
          seen.add(phrase)
          out.push(phrase)
        }
        return out.length < cap
      }
      const pos = positions[k] as number
      for (const lemma of options[pos] as string[]) {
        const next = [...current]
        next[pos] = lemma
        if (!walk(k + 1, next)) return false
      }
      return true
    }
    return walk(0, [...tokens])
  }

  for (let size = 1; size <= substitutable.length; size++) {
    for (const combo of combinations(substitutable, size)) {
      if (!emit(combo)) return out
    }
  }
  return out
}

/** Index combinations of `items` of the given size, in lexicographic order. */
function combinations(items: readonly number[], size: number): number[][] {
  const result: number[][] = []
  const rec = (start: number, acc: number[]) => {
    if (acc.length === size) {
      result.push(acc)
      return
    }
    for (let i = start; i < items.length; i++) rec(i + 1, [...acc, items[i] as number])
  }
  rec(0, [])
  return result
}

export interface HeadwordGroup {
  headword: string
  /** Smallest source order among the group's entries (stable tie-breaker). */
  sortOrder: number
}

/**
 * BR-DICT-03 step 1: exact matches are grouped by original headword. A capitalized headword (proper noun, `March`)
 * ranks first only when the selection is capitalized and not sentence-initial; otherwise lower-case headwords rank
 * first. Ties keep source order.
 */
export function rankExactGroups<T extends HeadwordGroup>(
  groups: readonly T[],
  opts: { capitalized: boolean; sentenceStart: boolean },
): T[] {
  const preferCapital = opts.capitalized && !opts.sentenceStart
  const isCapital = (g: T) => /^\p{Lu}/u.test(g.headword)
  return [...groups].sort((a, b) => {
    const ca = isCapital(a) === preferCapital ? 0 : 1
    const cb = isCapital(b) === preferCapital ? 0 : 1
    return ca - cb || a.sortOrder - b.sortOrder || a.headword.localeCompare(b.headword)
  })
}

/**
 * BR-DICT-04: compact keys under which an existing user word is searched: the query, every returned headword and
 * every phrase-lemma candidate.
 */
export function userWordKeys(
  query: PreparedLookup,
  headwords: readonly string[],
  candidates: readonly string[],
): string[] {
  const keys = new Set(query.compacts)
  for (const h of headwords) keys.add(compactKey(h))
  for (const c of candidates) keys.add(compactKey(c))
  keys.delete('')
  return [...keys]
}
