import { normalizeKey } from '@el/core'

// Transformation of one Kaikki (Wiktextract) English JSONL line into dictionary rows (ADR-0004, ARCHITECTURE §6).
// Pure: no I/O. Kaikki fields used: word, pos, lang_code, tags, sounds[].ipa, forms[], senses[] (glosses, tags,
// examples, form_of, alt_of, translations) and translations[] (code/lang_code "ru", word, sense).

interface KaikkiTranslation {
  code?: string
  lang_code?: string
  word?: string
  sense?: string
}
interface KaikkiSense {
  glosses?: string[]
  tags?: string[]
  examples?: { text?: string; english?: string; translation?: string; type?: string; ref?: string }[]
  form_of?: { word?: string }[]
  alt_of?: { word?: string }[]
  translations?: KaikkiTranslation[]
}
interface KaikkiEntry {
  word?: string
  pos?: string
  lang_code?: string
  tags?: string[]
  sounds?: { ipa?: string }[]
  forms?: { form?: string; tags?: string[] }[]
  senses?: KaikkiSense[]
  translations?: KaikkiTranslation[]
}

export interface TranslationOut {
  text: string
  textNorm: string
  hint: string | null
}
export interface SenseOut {
  gloss: string | null
  tags: string[]
  examples: { text: string }[]
  translations: TranslationOut[]
}
export interface EntryOut {
  headword: string
  pos: string
  ipa: string[]
  tags: string[]
  senses: SenseOut[]
}
export type FormKind = 'inflection' | 'spelling_variant' | 'misspelling'
export interface FormOut {
  formNorm: string
  lemmaNorm: string
  kind: FormKind
  tags: string[]
}

export const MAX_HEADWORD_CHARS = 80
const MAX_EXAMPLES = 3
const MAX_EXAMPLE_CHARS = 250
const MAX_IPA = 3

// Parts of speech that are not words a reader selects in a text.
const SKIP_POS = new Set([
  'prefix',
  'suffix',
  'infix',
  'interfix',
  'circumfix',
  'affix',
  'character',
  'symbol',
  'punct',
  'romanization',
])
// alt_of senses with these tags are real meanings (abbreviations), not spelling variants.
const ABBREVIATION_TAGS = ['abbreviation', 'initialism', 'acronym', 'clipping', 'contraction', 'ellipsis']
// forms[] rows that are table metadata or not alternative spellings.
const SKIP_FORM_TAGS = [
  'table-tags',
  'inflection-template',
  'class',
  'romanization',
  'canonical',
  ...ABBREVIATION_TAGS,
]
const LATIN = /\p{Script=Latin}/u
const CYRILLIC = /\p{Script=Cyrillic}/u

const norm = (s: string) => normalizeKey(s, 'en')
const without = (tags: string[] | undefined, ...drop: string[]) =>
  (tags ?? []).filter((t) => !drop.includes(t))

/** Returns null when the line is not an English entry worth keeping; forms are returned either way. */
export function transformKaikkiEntry(raw: unknown): { entry: EntryOut | null; forms: FormOut[] } {
  const e = raw as KaikkiEntry
  const forms: FormOut[] = []
  const word = typeof e.word === 'string' ? e.word.trim() : ''
  const pos = typeof e.pos === 'string' ? e.pos : ''
  if (
    e.lang_code !== 'en' ||
    word === '' ||
    word.length > MAX_HEADWORD_CHARS ||
    !LATIN.test(word) ||
    pos === ''
  )
    return { entry: null, forms }
  if (SKIP_POS.has(pos)) return { entry: null, forms }
  const wordNorm = norm(word)
  if (wordNorm === '') return { entry: null, forms }

  const addForm = (formText: string, lemmaText: string, kind: FormKind, tags: string[]) => {
    const formNorm = norm(formText)
    const lemmaNorm = norm(lemmaText)
    if (formNorm === '' || lemmaNorm === '' || formNorm === lemmaNorm) return
    if (formText.length > MAX_HEADWORD_CHARS || !LATIN.test(formNorm)) return
    // A lemma longer than its form is not its lemma ("gray" is not a form of "gray out"; gloss fragments such as
    // "for humorous" parsed as targets).
    if (lemmaNorm.split(' ').length > formNorm.split(' ').length) return
    forms.push({ formNorm, lemmaNorm, kind, tags })
  }

  // Inflections and alternative spellings listed on the lemma's own entry.
  for (const f of e.forms ?? []) {
    if (typeof f.form !== 'string') continue
    const tags = f.tags ?? []
    if (tags.some((t) => SKIP_FORM_TAGS.includes(t))) continue
    // "more considered" / "most considered" are analytic comparatives, not forms to look up.
    if (/^(more|most) /.test(f.form) && (tags.includes('comparative') || tags.includes('superlative')))
      continue
    // Wiktextract sometimes lists a reference to the usage notes as an alternative form.
    if (f.form === 'usage notes') continue
    if (tags.includes('misspelling')) addForm(f.form, word, 'misspelling', without(tags, 'misspelling'))
    else if (tags.includes('alternative'))
      addForm(f.form, word, 'spelling_variant', without(tags, 'alternative'))
    else addForm(f.form, word, 'inflection', tags)
  }

  const kept: KaikkiSense[] = []
  for (const s of e.senses ?? []) {
    const tags = s.tags ?? []
    const formOf = (s.form_of ?? []).filter((x) => typeof x.word === 'string')
    if (formOf.length > 0) {
      for (const fo of formOf) addForm(word, fo.word as string, 'inflection', without(tags, 'form-of'))
      continue
    }
    const altOf = (s.alt_of ?? []).filter((x) => typeof x.word === 'string')
    const isAbbreviation = tags.some((t) => ABBREVIATION_TAGS.includes(t))
    if (altOf.length > 0 && !isAbbreviation) {
      // BR-DICT-06: misspellings are never shown; they only point to the correct form.
      const kind: FormKind = tags.includes('misspelling') ? 'misspelling' : 'spelling_variant'
      for (const a of altOf) addForm(word, a.word as string, kind, without(tags, 'alt-of', 'misspelling'))
      continue
    }
    if (tags.includes('misspelling')) continue
    kept.push(s)
  }

  const glossSenses = kept.filter((s) => lastGloss(s) !== null)
  const senses: SenseOut[] = glossSenses.map((s) => ({
    gloss: lastGloss(s),
    tags: s.tags ?? [],
    examples: pickExamples(s),
    translations: [],
  }))

  // Russian translations come with a short sense label ("think about seriously"), either at entry level or already
  // attached to a sense by Wiktextract (which sometimes picks the wrong sense). Each label goes to the definition that
  // shares most of its words; a label without a good match becomes a translation-only sense shown with the label
  // (`color`: колорит for "interest, especially in a selective area" is not a coat-of-arms colour). Only translations
  // without any label stay on the sense Wiktextract chose.
  const pending: { t: KaikkiTranslation; sense: number }[] = [
    ...(e.translations ?? []).filter(isRussian).map((t) => ({ t, sense: -1 })),
    ...glossSenses.flatMap((gs, i) =>
      (gs.translations ?? []).filter(isRussian).map((t) => ({ t, sense: i })),
    ),
  ]
  if (pending.length > 0) {
    const labelOf = (t: KaikkiTranslation) => t.sense?.trim() || ''
    const labels = [...new Set(pending.map((p) => labelOf(p.t)))]
    const targets = assignLabels(
      senses.map((s) => s.gloss ?? ''),
      labels,
    )
    const orphanSenses = new Map<string, SenseOut>()
    for (const p of pending) {
      const label = labelOf(p.t)
      const matched = targets[labels.indexOf(label)] as number
      const target = matched >= 0 ? matched : label === '' ? p.sense : -1
      let sense: SenseOut
      if (target >= 0) sense = senses[target] as SenseOut
      else {
        sense = orphanSenses.get(label) ?? { gloss: null, tags: [], examples: [], translations: [] }
        orphanSenses.set(label, sense)
      }
      sense.translations.push(...ruTranslations([p.t], label === '' ? null : label))
    }
    senses.push(...orphanSenses.values())
  }
  for (const s of senses) s.translations = dedupeTranslations(s.translations)

  if (senses.length === 0) return { entry: null, forms }
  return {
    entry: { headword: word, pos, ipa: pickIpa(e), tags: e.tags ?? [], senses },
    forms,
  }
}

function lastGloss(s: KaikkiSense): string | null {
  const glosses = (s.glosses ?? []).filter((g) => typeof g === 'string' && g.trim() !== '')
  const g = glosses[glosses.length - 1]
  return g === undefined ? null : g.trim()
}

function isRussian(t: KaikkiTranslation): boolean {
  return (t.lang_code === 'ru' || t.code === 'ru') && typeof t.word === 'string' && CYRILLIC.test(t.word)
}

function ruTranslations(list: KaikkiTranslation[], hint: string | null): TranslationOut[] {
  return list.filter(isRussian).map((t) => {
    const text = cleanTranslation(t.word as string)
    return { text, textNorm: normalizeKey(text, 'ru'), hint: hint ?? (t.sense?.trim() || null) }
  })
}

/**
 * Some translation cells carry Latin-script qualifiers after the word (`сдать pf trans.`, `бросить pf the habit`):
 * everything from the first Latin word on is dropped.
 */
export function cleanTranslation(word: string): string {
  const tokens = word.trim().split(/\s+/)
  const firstLatin = tokens.findIndex((t) => LATIN.test(t))
  return (firstLatin > 0 ? tokens.slice(0, firstLatin) : tokens).join(' ')
}

function dedupeTranslations(list: TranslationOut[]): TranslationOut[] {
  const seen = new Set<string>()
  return list.filter((t) => {
    if (t.textNorm === '' || seen.has(t.textNorm)) return false
    seen.add(t.textNorm)
    return true
  })
}

/** Short illustrative examples first, then quotations; at most 3, each at most 250 characters. */
function pickExamples(s: KaikkiSense): { text: string }[] {
  const all = (s.examples ?? []).filter(
    (x) => typeof x.text === 'string' && x.text.trim() !== '' && x.text.length <= MAX_EXAMPLE_CHARS,
  )
  const isQuote = (x: { type?: string; ref?: string }) =>
    x.type === 'quote' || x.type === 'quotation' || !!x.ref
  const ordered = [...all.filter((x) => !isQuote(x)), ...all.filter(isQuote)]
  return ordered.slice(0, MAX_EXAMPLES).map((x) => ({ text: (x.text as string).trim() }))
}

/** Phonemic transcriptions (/…/) first; at most 3, duplicates removed. */
function pickIpa(e: KaikkiEntry): string[] {
  const all = [
    ...new Set(
      (e.sounds ?? []).map((s) => s.ipa).filter((x): x is string => typeof x === 'string' && x !== ''),
    ),
  ]
  const phonemic = all.filter((x) => x.startsWith('/'))
  return (phonemic.length > 0 ? phonemic : all).slice(0, MAX_IPA)
}

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'or',
  'and',
  'in',
  'on',
  'for',
  'with',
  'as',
  'be',
  'by',
  'at',
  'from',
  'into',
  'that',
  'which',
  'is',
  'something',
  'someone',
  'somebody',
  'one',
  'sb',
  'sth',
  'etc',
])

function contentWords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w !== '' && !STOPWORDS.has(w))
  return new Set(words.map(stem))
}

function stem(w: string): string {
  if (w.length >= 5 && w.endsWith('ing')) return w.slice(0, -3)
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

/**
 * Index of the gloss each translation-table label belongs to, or -1 for "no good match" (stored as a
 * translation-only sense). Score = share of the label's content words found in the gloss; at least half must match.
 * An entry with one gloss takes every label.
 */
export function assignLabels(glosses: string[], labels: string[]): number[] {
  const glossWords = glosses.map(contentWords)
  return labels.map((label) => {
    if (glosses.length === 1) return 0
    const lw = contentWords(label)
    if (lw.size === 0) return -1
    let best = -1
    let bestScore = 0
    glossWords.forEach((gw, i) => {
      let hits = 0
      for (const w of lw) if (gw.has(w)) hits++
      const score = hits / lw.size
      if (score > bestScore) {
        bestScore = score
        best = i
      }
    })
    return bestScore >= 0.5 ? best : -1
  })
}
