/**
 * Context sentence (BR-OCC-05, BR-NORM-08): the sentence of the clean page text that contains a selection,
 * at most 300 characters, with the selection's offsets inside it (UTF-16 code units).
 */

export const MAX_SENTENCE = 300

export interface ContextSentence {
  sentence: string
  selectionStart: number
  selectionEnd: number
  /** The selection begins the sentence (proper-noun ranking, BR-DICT-03). */
  sentenceStart: boolean
}

// Abbreviations after which a period does not end a sentence. `etc.` ends one unless lower case follows.
const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'mt',
  'vs',
  'cf',
  'fig',
  'figs',
  'no',
  'nos',
  'vol',
  'vols',
  'p',
  'pp',
  'ch',
  'sec',
  'approx',
  'e.g',
  'i.e',
  'eg',
  'ie',
  'viz',
  'al',
  'ed',
  'eds',
  'rev',
  'gen',
  'col',
  'lt',
  'sgt',
  'capt',
  'gov',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'u.s',
  'u.k',
  'a.m',
  'p.m',
  'inc',
  'ltd',
  'co',
  'corp',
])

let segmenter: Intl.Segmenter | null = null

/** Sentence spans [start, end) of one paragraph (positions relative to `text`). */
function sentenceSpans(text: string, from: number, to: number): [number, number][] {
  segmenter ??= new Intl.Segmenter('en', { granularity: 'sentence' })
  const spans: [number, number][] = []
  for (const seg of segmenter.segment(text.slice(from, to))) {
    const s = from + seg.index
    const e = s + seg.segment.length
    const prev = spans[spans.length - 1]
    if (prev && continuesSentence(text.slice(prev[0], prev[1]), seg.segment)) prev[1] = e
    else spans.push([s, e])
  }
  return spans
}

function continuesSentence(previous: string, next: string): boolean {
  const lastWord = /(\S+)\s*$/.exec(previous)?.[1] ?? ''
  if (!lastWord.endsWith('.')) return false
  const word = lastWord
    .slice(0, -1)
    .replace(/^[("'“‘[]+/, '')
    .toLowerCase()
  if (/^\p{Lu}$/u.test(lastWord.slice(0, -1))) return true // an initial: "J. Smith"
  if (ABBREVIATIONS.has(word)) return true
  return /^\s*[\p{Ll}\p{N}]/u.test(next) // "etc. and so on"
}

/** Cuts a long sentence to `max` characters around the selection, at word boundaries, marking cuts with "…". */
function truncate(
  sentence: string,
  start: number,
  end: number,
  max: number,
): { sentence: string; start: number; end: number } {
  if (sentence.length <= max) return { sentence, start, end }
  const budget = max - 2 // room for "…" on both sides
  // A selection longer than the budget keeps its beginning (callers limit selections to 80 characters).
  if (end - start > budget) end = start + budget
  const selection = end - start
  let a = Math.max(0, Math.min(start - Math.floor((budget - selection) / 2), sentence.length - budget))
  let b = Math.min(sentence.length, a + budget)
  if (a > 0) {
    const space = sentence.indexOf(' ', a)
    if (space !== -1 && space < start) a = space + 1
    else if (isLowSurrogate(sentence.charCodeAt(a))) a++
  }
  if (b < sentence.length) {
    const space = sentence.lastIndexOf(' ', b)
    if (space >= end) b = space
    else if (isLowSurrogate(sentence.charCodeAt(b))) b--
  }
  const prefix = a > 0 ? '…' : ''
  const suffix = b < sentence.length ? '…' : ''
  return {
    sentence: prefix + sentence.slice(a, b) + suffix,
    start: start - a + prefix.length,
    end: end - a + prefix.length,
  }
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}

/**
 * The sentence of `text` that contains [start, end). A selection that runs over a sentence end takes all touched
 * sentences; one that runs into the next paragraph is cut at the paragraph end (callers pass refined offsets).
 */
export function contextSentence(
  text: string,
  start: number,
  end: number,
  max: number = MAX_SENTENCE,
): ContextSentence | null {
  if (start < 0 || end > text.length || start >= end) return null
  const pFrom = text.lastIndexOf('\n', start - 1) + 1
  const nl = text.indexOf('\n', start)
  const pTo = nl === -1 ? text.length : nl
  end = Math.min(end, pTo)
  if (start >= end) return null

  const spans = sentenceSpans(text, pFrom, pTo)
  const first = spans.find(([, e]) => e > start) ?? spans[spans.length - 1]!
  const last = spans.find(([, e]) => e >= end) ?? spans[spans.length - 1]!
  let s = first[0]
  let e = last[1]
  while (s < start && /\s/.test(text[s]!)) s++
  while (e > end && /\s/.test(text[e - 1]!)) e--
  // Boundaries move to grapheme edges, so normalizing the three parts separately equals normalizing the whole
  // sentence (the server applies NFC to the whole sentence, BR-NORM-08).
  while (start > s && /\p{M}/u.test(text[start]!)) start--
  while (end < e && /\p{M}/u.test(text[end]!)) end++

  const raw = text.slice(s, e)
  // BR-NORM-08: offsets refer to the NFC sentence. Normalizing the parts keeps the selection's offsets exact.
  const before = raw.slice(0, start - s).normalize('NFC')
  const selected = raw.slice(start - s, end - s).normalize('NFC')
  const after = raw.slice(end - s).normalize('NFC')
  const cut = truncate(before + selected + after, before.length, before.length + selected.length, max)
  return {
    sentence: cut.sentence,
    selectionStart: cut.start,
    selectionEnd: cut.end,
    sentenceStart: /^[^\p{L}\p{N}]*$/u.test(before),
  }
}

/** BR-DICT-02: client pre-checks before a lookup (no server call for these). */
export type PrecheckResult = 'ok' | 'empty' | 'not_english' | 'too_long'

export function precheckSelection(text: string): PrecheckResult {
  const t = text.normalize('NFKC').trim()
  if (!/[\p{L}\p{N}]/u.test(t)) return 'empty'
  if (t.length > 80 || t.split(/\s+/).length > 8) return 'too_long'
  if (/\p{Script=Cyrillic}/u.test(t)) return 'not_english'
  if (!/\p{Script=Latin}/u.test(t)) return 'empty'
  return 'ok'
}
