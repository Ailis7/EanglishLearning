import { normalizeKey, splitTopLevel } from '@el/core'
import { cleanTranslation, MAX_HEADWORD_CHARS } from './kaikki-en.js'

// FreeDict eng-rus (WikDict) TEI (ADR-0004): `entry/form/orth` (headword), `form/pron` (IPA), `gramGrp/pos`
// (missing for some phrases), and per sense `cit[@type=trans]/quote` (Russian, with stress marks) plus a nested
// `sense/def` with the short sense label of the Wiktionary translation table. Pure: no I/O.

export interface FreeDictSense {
  /** The translation table's sense label ("think about seriously"), or null. */
  label: string | null
  translations: { text: string; textNorm: string }[]
}
export interface FreeDictEntry {
  headword: string
  headwordNorm: string
  /** Kaikki part of speech, or null when the TEI entry has none. */
  pos: string | null
  ipa: string[]
  senses: FreeDictSense[]
}

// TEI `pos` values → Kaikki `pos`. Values not listed (prefix, suffix, symbol) are skipped like in Kaikki English.
const POS: Record<string, string> = {
  n: 'noun',
  v: 'verb',
  adj: 'adj',
  adv: 'adv',
  pn: 'name',
  phraseologicalUnit: 'phrase',
  proverb: 'proverb',
  interjection: 'intj',
  preposition: 'prep',
  postposition: 'postp',
  conjunction: 'conj',
  determiner: 'det',
  numeral: 'num',
  pronoun: 'pron',
  particle: 'particle',
}
const MAX_IPA = 3
const CYRILLIC = /\p{Script=Cyrillic}/u
const LATIN = /\p{Script=Latin}/u

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/**
 * Splits a TEI text stream into `<entry>` elements without holding the whole file. The WikDict export writes each
 * entry as a flat, regular element, so a chunk splitter plus a small tag tokenizer per entry is enough.
 */
export async function* teiEntries(chunks: AsyncIterable<string>): AsyncGenerator<string> {
  let buf = ''
  for await (const chunk of chunks) {
    buf += chunk
    let end = buf.indexOf('</entry>')
    while (end >= 0) {
      const start = buf.lastIndexOf('<entry', end)
      if (start >= 0) yield buf.slice(start, end + '</entry>'.length)
      buf = buf.slice(end + '</entry>'.length)
      end = buf.indexOf('</entry>')
    }
    // Keep only a possible partial entry.
    const open = buf.lastIndexOf('<entry')
    buf = open >= 0 ? buf.slice(open) : buf.slice(-16)
  }
}

/** Reads the `<edition>` from the TEI header (the FreeDict version, e.g. 2026.12.07). */
export function teiEdition(head: string): string | null {
  const m = /<edition>([^<]*)<\/edition>/.exec(head)
  return m?.[1]?.trim() || null
}

/** Parses one `<entry>…</entry>`; null when it is not usable (no headword, affix, no Russian translation). */
export function parseTeiEntry(xml: string): FreeDictEntry | null {
  let headword = ''
  let teiPos: string | null = null
  const ipa: string[] = []
  const senses: FreeDictSense[] = []

  let senseDepth = 0
  let current: { label: string | null; quotes: string[] } | null = null
  let inRussianCit = false
  let field: 'orth' | 'pron' | 'pos' | 'quote' | 'def' | null = null
  let text = ''

  const tagRe = /<(\/?)([A-Za-z:]+)([^>]*?)(\/?)>|([^<]+)/g
  for (const m of xml.matchAll(tagRe)) {
    const [, closing, name, attrs, selfClosing, chars] = m
    if (chars !== undefined) {
      if (field !== null) text += chars
      continue
    }
    if (selfClosing) continue
    if (!closing) {
      if (name === 'sense') {
        senseDepth++
        if (senseDepth === 1) current = { label: null, quotes: [] }
      } else if (name === 'cit') {
        inRussianCit = /type="trans"/.test(attrs ?? '') && !/xml:lang="(?!ru")[^"]*"/.test(attrs ?? '')
      } else if (
        name === 'orth' ||
        name === 'pron' ||
        name === 'pos' ||
        name === 'def' ||
        (name === 'quote' && inRussianCit)
      ) {
        field = name
        text = ''
      }
      continue
    }
    // Closing tag.
    if (name === 'sense') {
      if (senseDepth === 1 && current !== null) {
        const translations = dedupe(current.quotes)
        if (translations.length > 0) senses.push({ label: current.label, translations })
        current = null
      }
      senseDepth = Math.max(0, senseDepth - 1)
    } else if (name === 'cit') {
      inRussianCit = false
    } else if (field !== null && name === field) {
      const value = decodeXml(text).replace(/\s+/g, ' ').trim()
      if (field === 'orth' && headword === '') headword = value
      else if (field === 'pron' && value !== '' && !ipa.includes(value)) ipa.push(value)
      else if (field === 'pos' && teiPos === null) teiPos = value
      else if (field === 'def' && current !== null && current.label === null && value !== '')
        current.label = value
      else if (field === 'quote' && current !== null && value !== '') current.quotes.push(value)
      field = null
    }
  }

  if (headword === '' || headword.length > MAX_HEADWORD_CHARS || !LATIN.test(headword)) return null
  let pos: string | null = null
  if (teiPos !== null) {
    pos = POS[teiPos] ?? null
    if (pos === null) return null
  }
  const headwordNorm = normalizeKey(headword, 'en')
  if (headwordNorm === '' || senses.length === 0) return null
  const phonemic = ipa.filter((x) => x.startsWith('/'))
  return {
    headword,
    headwordNorm,
    pos,
    ipa: (phonemic.length > 0 ? phonemic : ipa).slice(0, MAX_IPA),
    senses,
  }
}

function dedupe(quotes: string[]): { text: string; textNorm: string }[] {
  const seen = new Set<string>()
  const out: { text: string; textNorm: string }[] = []
  for (const q of quotes) {
    const text = cleanTranslation(q)
    if (!CYRILLIC.test(text)) continue
    const textNorm = normalizeKey(text, 'ru')
    if (textNorm === '' || seen.has(textNorm)) continue
    seen.add(textNorm)
    out.push({ text, textNorm })
  }
  return out
}

/**
 * Key for "same translation" when merging sources, from the original text: parenthesised parts are ignored, so
 * FreeDict `претендова́ть (на)` duplicates Kaikki `претендова́ть` (BR-TRANS-01 expands both the same way later).
 */
export function translationDedupKey(text: string): string {
  return normalizeKey(text.replace(/\([^()]*\)/g, ' '), 'ru')
}

/** Dedup keys of every item of a translation cell (Kaikki keeps a few cells such as `утвержде́ние, заявле́ние`). */
export function translationDedupKeys(text: string): string[] {
  return splitTopLevel(text).map(translationDedupKey)
}
