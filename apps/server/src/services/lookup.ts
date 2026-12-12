import type { DictionaryEntry, LookupMatch, LookupResponse, MatchType } from '@el/contracts'
import { phraseLemmaCandidates, prepareLookup, rankExactGroups, userWordKeys } from '@el/core'
import {
  findEntriesByKeys,
  findEntriesByNorms,
  findForms,
  findSimilarHeadwords,
  isDictionaryImported,
  loadSenses,
  type EntryRow,
  type FormRow,
  type Queryable,
} from '@el/db'
import { ApiError } from '../problem.js'

/** Finds the personal word for BR-DICT-04 (the vocabulary service provides it; scripts use `noUserWords`). */
export type UserWordFinder = (compactKeys: string[]) => Promise<LookupResponse['userWord']>
export const noUserWords: UserWordFinder = async () => null

/** BR-DICT-01..05: local dictionary lookup. */
export async function lookup(
  db: Queryable,
  raw: string,
  opts: { sentenceStart: boolean; findUserWord?: UserWordFinder },
): Promise<LookupResponse> {
  const prepared = prepareLookup(raw)
  if (prepared.kind === 'too_long')
    throw new ApiError(422, 'SELECTION_TOO_LONG', 'Selection too long', 'At most 8 words or 80 characters')
  if (prepared.kind === 'empty')
    throw new ApiError(400, 'VALIDATION_ERROR', 'Nothing to look up', 'The query has no English letters')
  if (!(await isDictionaryImported(db)))
    throw new ApiError(
      503,
      'DICTIONARY_NOT_IMPORTED',
      'Dictionary not imported',
      'Run "pnpm dict:import" first',
    )

  const groups: { headword: string; matchType: MatchType; formTags?: string[]; rows: EntryRow[] }[] = []
  let candidates: string[] = []

  // Step 1: exact (normalized or compact headword).
  const exact = await findEntriesByKeys(db, prepared.keys, prepared.compacts)
  const rankOpts = { capitalized: prepared.capitalized, sentenceStart: opts.sentenceStart }
  // Matches by compact key only rank after headword and lemma matches ("students" → student before "Student's").
  const byNorm = exact.filter((e) => prepared.keys.includes(e.headwordNorm))
  const byCompactOnly = exact.filter((e) => !prepared.keys.includes(e.headwordNorm))
  for (const g of rankExactGroups(groupByHeadword(byNorm), rankOpts))
    groups.push({ headword: g.headword, matchType: 'exact', rows: g.rows })

  // Step 2: the query as an inflected form or spelling variant; the form's own entry stays first.
  const forms = await findForms(db, 'en', prepared.keys)
  const shown = new Set(exact.map((e) => e.headwordNorm))
  const lemmaGroups = await lemmaMatches(db, forms, shown)
  groups.push(...lemmaGroups)
  // Headwords equal only by compact key (well known = well-known) follow; they still count as exact matches.
  for (const g of rankExactGroups(groupByHeadword(byCompactOnly), rankOpts))
    groups.push({ headword: g.headword, matchType: 'exact', rows: g.rows })

  // Step 3: phrase lemma, only when nothing matched so far.
  if (groups.length === 0 && prepared.tokens.length > 1) {
    const tokenForms = await findForms(db, 'en', [...new Set(prepared.tokens)])
    const byToken = new Map<string, string[]>()
    for (const f of tokenForms) byToken.set(f.formNorm, [...(byToken.get(f.formNorm) ?? []), f.lemmaNorm])
    candidates = phraseLemmaCandidates(prepared.tokens, (t) => byToken.get(t) ?? [])
    const rows = await findEntriesByNorms(db, candidates)
    const first = candidates.find((c) => rows.some((r) => r.headwordNorm === c))
    if (first !== undefined) {
      for (const g of groupByHeadword(rows.filter((r) => r.headwordNorm === first)))
        groups.push({ headword: g.headword, matchType: 'phrase_lemma', rows: g.rows })
    }
  }

  const matches = await withSenses(db, groups)
  // Step 4: suggestions when nothing was found.
  const suggestions = matches.length === 0 ? await findSimilarHeadwords(db, prepared.norm, 5) : []
  const findUserWord = opts.findUserWord ?? noUserWords
  const userWord = await findUserWord(
    userWordKeys(
      prepared,
      matches.map((m) => m.headword),
      candidates,
    ),
  )
  return { query: prepared.query, matches, suggestions, userWord }
}

function groupByHeadword(rows: EntryRow[]): { headword: string; sortOrder: number; rows: EntryRow[] }[] {
  const map = new Map<string, { headword: string; sortOrder: number; rows: EntryRow[] }>()
  for (const r of rows) {
    const g = map.get(r.headword)
    if (g) {
      g.rows.push(r)
      g.sortOrder = Math.min(g.sortOrder, r.sortOrder)
    } else map.set(r.headword, { headword: r.headword, sortOrder: r.sortOrder, rows: [r] })
  }
  return [...map.values()]
}

async function lemmaMatches(db: Queryable, forms: FormRow[], shown: Set<string>) {
  // One group per lemma; an inflection link wins over a spelling-variant link for the matchType.
  const byLemma = new Map<string, { matchType: MatchType; tags: Set<string> }>()
  for (const f of forms) {
    if (shown.has(f.lemmaNorm)) continue
    const matchType: MatchType = f.kind === 'inflection' ? 'lemma' : 'variant'
    const current = byLemma.get(f.lemmaNorm)
    const tags = current?.tags ?? new Set<string>()
    for (const t of f.tags) tags.add(t)
    if (f.kind === 'misspelling') tags.add('misspelling')
    byLemma.set(f.lemmaNorm, {
      matchType: current?.matchType === 'lemma' ? 'lemma' : matchType,
      tags,
    })
  }
  if (byLemma.size === 0) return []
  const rows = await findEntriesByNorms(db, [...byLemma.keys()])
  const out: { headword: string; matchType: MatchType; formTags: string[]; rows: EntryRow[] }[] = []
  for (const [lemma, info] of byLemma) {
    const lemmaRows = rows.filter((r) => r.headwordNorm === lemma)
    // A form of "good" is not the name "Good": capitalized headwords are dropped when a lower-case one exists.
    const lemmaGroups = groupByHeadword(lemmaRows)
    const lower = lemmaGroups.filter((g) => !/^\p{Lu}/u.test(g.headword))
    for (const g of rankExactGroups(lower.length > 0 ? lower : lemmaGroups, {
      capitalized: false,
      sentenceStart: false,
    }))
      out.push({
        headword: g.headword,
        matchType: info.matchType,
        formTags: [...info.tags].sort(),
        rows: g.rows,
      })
  }
  return out
}

async function withSenses(
  db: Queryable,
  groups: { headword: string; matchType: MatchType; formTags?: string[]; rows: EntryRow[] }[],
): Promise<LookupMatch[]> {
  const senses = await loadSenses(
    db,
    groups.flatMap((g) => g.rows.map((r) => r.id)),
  )
  const byEntry = new Map<number, typeof senses>()
  for (const s of senses) byEntry.set(s.entryId, [...(byEntry.get(s.entryId) ?? []), s])
  return groups.map((g) => ({
    headword: g.headword,
    matchType: g.matchType,
    ...(g.formTags === undefined ? {} : { formTags: g.formTags }),
    entries: g.rows.map((r): DictionaryEntry => ({
      pos: r.pos,
      ipa: r.ipa,
      tags: r.tags,
      senses: (byEntry.get(r.id) ?? []).map((s) => ({
        gloss: s.gloss,
        hint: s.gloss === null ? (s.translations[0]?.hint ?? null) : null,
        tags: s.tags,
        // BR-DICT-05: at most 3 examples.
        examples: s.examples.slice(0, 3),
        translations: s.translations.map((t) => ({ text: t.text, source: t.source })),
      })),
    })),
  }))
}
