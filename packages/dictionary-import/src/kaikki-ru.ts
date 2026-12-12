import { normalizeKey } from '@el/core'

// Kaikki (Wiktextract) Russian dictionary, used only for Russian form → lemma links and verb aspect pairs
// (ADR-0004, D7, BR-EVAL-05) and for the Russian real-word lexicon (BR-EVAL-07). Pure: no I/O.

interface KaikkiRuForm {
  form?: string
  tags?: string[]
  source?: string
}
interface KaikkiRuSense {
  tags?: string[]
  form_of?: { word?: string }[]
}
interface KaikkiRuEntry {
  word?: string
  pos?: string
  lang_code?: string
  forms?: KaikkiRuForm[]
  senses?: KaikkiRuSense[]
}

export type RuFormKind = 'inflection' | 'aspect_pair'
export interface RuFormOut {
  formNorm: string
  lemmaNorm: string
  kind: RuFormKind
  tags: string[]
}
export interface RuEntryOut {
  /** Normalized lemma, or null when the line is not a usable Russian entry. */
  lemmaNorm: string | null
  /** Whether the lemma belongs to the real-word lexicon (BR-EVAL-07 filter). */
  inLexicon: boolean
  forms: RuFormOut[]
}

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
/** BR-EVAL-07: words that only have senses with these tags are not in the lexicon. */
export const LEXICON_EXCLUDED_TAGS = [
  'misspelling',
  'obsolete',
  'archaic',
  'dialectal',
  'rare',
  'abbreviation',
]
// Inflection-table rows that are metadata, and old-orthography rows (pre-1918 spellings such as собакѣ).
const SKIP_TABLE_TAGS = ['table-tags', 'inflection-template', 'class', 'romanization', 'canonical', 'dated']
// Grammatical tags that make a head-line form or a form-of sense an inflection (not a derived word such as a
// diminutive, a relational adjective or a feminine equivalent).
const INFLECTION_TAGS = new Set([
  'nominative',
  'genitive',
  'dative',
  'accusative',
  'instrumental',
  'prepositional',
  'locative',
  'partitive',
  'vocative',
  'plural',
  'first-person',
  'second-person',
  'third-person',
  'past',
  'present',
  'future',
  'imperative',
  'participle',
  'short-form',
])
const DERIVATION_TAGS = [
  'diminutive',
  'augmentative',
  'pejorative',
  'endearing',
  'comparative',
  'superlative',
]
// Modern Russian words only: drops "-", romanizations, multi-word cells and pre-reform spellings (ѣ, і, ѳ, ѵ, and a
// word-final ъ as in котъ).
const RUSSIAN_WORD = /^[а-яё]*[а-щыьэюяё](?:-[а-яё]*[а-щыьэюяё])*$/u

const norm = (s: string) => normalizeKey(s, 'ru')

export function transformKaikkiRussianEntry(raw: unknown): RuEntryOut {
  const e = raw as KaikkiRuEntry
  const empty: RuEntryOut = { lemmaNorm: null, inLexicon: false, forms: [] }
  const word = typeof e.word === 'string' ? e.word.trim() : ''
  const pos = typeof e.pos === 'string' ? e.pos : ''
  if (e.lang_code !== 'ru' || word === '' || pos === '' || SKIP_POS.has(pos)) return empty
  const lemmaNorm = norm(word)
  if (!RUSSIAN_WORD.test(lemmaNorm)) return empty

  const forms: RuFormOut[] = []
  const add = (formText: string, lemmaText: string, kind: RuFormKind, tags: string[]) => {
    const f = norm(formText)
    const l = norm(lemmaText)
    if (f === l || !RUSSIAN_WORD.test(f) || !RUSSIAN_WORD.test(l)) return
    forms.push({ formNorm: f, lemmaNorm: l, kind, tags })
  }

  for (const f of e.forms ?? []) {
    if (typeof f.form !== 'string') continue
    const tags = f.tags ?? []
    if (tags.some((t) => SKIP_TABLE_TAGS.includes(t))) continue
    if (f.source === 'conjugation' || f.source === 'declension') {
      // Inflection tables: every cell is a form of this lemma. Analytic forms (буду считать) are not one word.
      add(f.form, word, 'inflection', tags)
      continue
    }
    // Head-line forms: aspect partners (рассмотреть for рассматривать) and a few key inflections.
    const aspect = tags.filter((t) => t === 'perfective' || t === 'imperfective')
    if (aspect.length > 0 && tags.length === aspect.length) add(f.form, word, 'aspect_pair', aspect)
    else if (isInflection(tags)) add(f.form, word, 'inflection', tags)
  }

  let realSenses = 0
  for (const s of e.senses ?? []) {
    const tags = s.tags ?? []
    const formOf = (s.form_of ?? []).filter((x) => typeof x.word === 'string')
    if (formOf.length > 0) {
      if (isInflection(tags)) {
        const formTags = tags.filter((t) => t !== 'form-of')
        for (const fo of formOf) add(word, fo.word as string, 'inflection', formTags)
      }
      continue
    }
    if (!tags.some((t) => LEXICON_EXCLUDED_TAGS.includes(t))) realSenses++
  }
  const inLexicon = realSenses > 0 || (e.senses ?? []).some((s) => (s.form_of ?? []).length > 0)
  return { lemmaNorm, inLexicon, forms }
}

function isInflection(tags: string[]): boolean {
  return tags.some((t) => INFLECTION_TAGS.has(t)) && !tags.some((t) => DERIVATION_TAGS.includes(t))
}
