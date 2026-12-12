export type Lang = 'en' | 'ru'

// BR-NORM-01 step 1: invisible characters removed, non-breaking spaces become spaces.
const INVISIBLE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g
const NBSP = /[\u00A0\u2007\u202F]/g
// BR-NORM-01 step 5.
const APOSTROPHES = /[’‘ʼ´′]/g
const DASHES = /[‐‑‒–—−]/g
// BR-NORM-01 step 6: characters stripped from both ends.
const EDGE_PUNCT = /^["“”«»„‹›()[\].,;:!?…]+|["“”«»„‹›()[\].,;:!?…]+$/gu
const COMBINING = /\p{M}/u
const CYRILLIC = /\p{Script=Cyrillic}/u
const LATIN = /\p{Script=Latin}/u
const STRESS_MARKS = new Set(['́', '̀'])

function collapse(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

/**
 * BR-NORM-01 step 4: Latin letters lose all diacritics (café → cafe); Cyrillic letters lose only stress marks
 * (й is kept) and ё becomes е.
 */
function stripMarks(text: string): string {
  const decomposed = text.normalize('NFD')
  let out = ''
  let base = ''
  for (const ch of decomposed) {
    if (!COMBINING.test(ch)) {
      base = ch
      out += ch
      continue
    }
    if (CYRILLIC.test(base)) {
      if (STRESS_MARKS.has(ch)) continue
      // ё/Ё = е + U+0308: drop the diaeresis so ё compares equal to е.
      if (ch === '̈' && (base === 'е' || base === 'Е')) continue
      out += ch
    }
    // Marks on Latin (and any other) letters are removed.
  }
  return out.normalize('NFC')
}

/** BR-NORM-01: identity and lookup key. `lang` is accepted for symmetry; Latin/Cyrillic are detected per letter. */
export function normalizeKey(text: string, _lang: Lang = 'en'): string {
  // Apostrophes are mapped before NFKC, which would decompose ´ into a space and a combining accent.
  let s = text.replace(INVISIBLE, '').replace(NBSP, ' ').replace(APOSTROPHES, "'")
  s = s.normalize('NFKC').toLowerCase()
  s = stripMarks(s)
  s = s.replace(APOSTROPHES, "'").replace(DASHES, '-')
  s = collapse(s).replace(EDGE_PUNCT, '')
  return collapse(s)
}

/** BR-NORM-02: hyphens, apostrophes and spaces removed; equal compact keys = same vocabulary item. */
export function compactKey(text: string, lang: Lang = 'en'): string {
  return normalizeKey(text, lang).replace(/[-' ]/g, '')
}

const HOMOGLYPHS: Record<string, string> = {
  a: 'а',
  c: 'с',
  e: 'е',
  o: 'о',
  p: 'р',
  x: 'х',
  y: 'у',
  k: 'к',
  m: 'м',
  t: 'т',
  b: 'в',
  h: 'н',
}

/** BR-NORM-03: Latin look-alikes inside a word that already contains Cyrillic letters become Cyrillic. */
function fixHomoglyphs(word: string): string {
  if (!CYRILLIC.test(word) || !LATIN.test(word)) return word
  return [...word].map((ch) => HOMOGLYPHS[ch] ?? ch).join('')
}

/**
 * BR-NORM-03 + BR-NORM-04: comparison form of an answer or an accepted variant. Punctuation is removed (except
 * apostrophes inside a word), hyphens become spaces, numbers become words.
 */
export function normalizeAnswer(text: string, lang: Lang): string {
  let s = normalizeKey(text, lang)
  // Keep apostrophes only between letters/digits; every other punctuation mark becomes a space.
  s = s.replace(/(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/gu, ' ')
  s = s.replace(/[^\p{L}\p{N}\p{M}' ]/gu, ' ')
  const words = collapse(s)
    .split(' ')
    .filter((w) => w !== '')
  const out = words.map((w) => {
    const fixed = lang === 'ru' ? fixHomoglyphs(w) : w
    return numberToWords(fixed, lang) ?? fixed
  })
  return collapse(out.join(' '))
}

const EN_UNITS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
]
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const RU_UNITS = [
  'ноль',
  'один',
  'два',
  'три',
  'четыре',
  'пять',
  'шесть',
  'семь',
  'восемь',
  'девять',
  'десять',
  'одиннадцать',
  'двенадцать',
  'тринадцать',
  'четырнадцать',
  'пятнадцать',
  'шестнадцать',
  'семнадцать',
  'восемнадцать',
  'девятнадцать',
]
const RU_TENS = [
  '',
  '',
  'двадцать',
  'тридцать',
  'сорок',
  'пятьдесят',
  'шестьдесят',
  'семьдесят',
  'восемьдесят',
  'девяносто',
]
const EN_ORDINAL_UNITS = [
  '',
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
  'thirteenth',
  'fourteenth',
  'fifteenth',
  'sixteenth',
  'seventeenth',
  'eighteenth',
  'nineteenth',
]

function cardinal(n: number, lang: Lang): string {
  const units = lang === 'en' ? EN_UNITS : RU_UNITS
  const tens = lang === 'en' ? EN_TENS : RU_TENS
  if (n === 100) return lang === 'en' ? 'hundred' : 'сто'
  if (n < 20) return units[n] as string
  const t = tens[Math.floor(n / 10)] as string
  return n % 10 === 0 ? t : `${t} ${units[n % 10] as string}`
}

function ordinal(n: number): string {
  if (n < 20) return EN_ORDINAL_UNITS[n] as string
  if (n === 20) return 'twentieth'
  if (n === 30) return 'thirtieth'
  return `${EN_TENS[Math.floor(n / 10)] as string} ${EN_ORDINAL_UNITS[n % 10] as string}`
}

/** BR-NORM-04: 0–100 as words; English ordinals 1st–31st. Returns null when the token is not such a number. */
export function numberToWords(token: string, lang: Lang): string | null {
  if (/^\d{1,3}$/.test(token)) {
    const n = Number(token)
    return n <= 100 ? cardinal(n, lang) : null
  }
  const m = /^(\d{1,2})(st|nd|rd|th)$/.exec(token)
  if (m && lang === 'en') {
    const n = Number(m[1])
    return n >= 1 && n <= 31 ? ordinal(n) : null
  }
  return null
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\bcan't\b/g, 'cannot'],
  [/\bwon't\b/g, 'will not'],
  [/\bshan't\b/g, 'shall not'],
  [/n't\b/g, ' not'],
  [/'m\b/g, ' am'],
  [/'re\b/g, ' are'],
  // 's is only expanded after words where it means "is" (not possessives such as one's or John's).
  [/\b(it|he|she|that|what|there|here|who|where|how)'s\b/g, '$1 is'],
  [/'ll\b/g, ' will'],
  [/'ve\b/g, ' have'],
  [/'d\b/g, ' would'],
]

/** BR-NORM-05: expands English contractions (`don't` → `do not`, `can't` → `cannot`). Input is normalized text. */
export function expandContractions(text: string): string {
  let s = text
  for (const [re, rep] of CONTRACTIONS) s = s.replace(re, rep)
  return collapse(s)
}

/** BR-NORM-05: the text and its expanded form (both are accepted variants). */
export function contractionVariants(text: string): string[] {
  const expanded = expandContractions(text)
  return expanded === text ? [text] : [text, expanded]
}

const ARTICLES = ['a', 'an', 'the']

/**
 * BR-NORM-06: removes a leading `to` and a leading article from the user's answer, but only when the canonical
 * target does not itself start with that word (`a few` ≠ `few`). Both arguments are normalized answers.
 */
export function stripLeadingMarkers(answer: string, target: string): string {
  const targetFirst = target.split(' ')[0]
  let words = answer.split(' ')
  if (words.length > 1 && words[0] === 'to' && targetFirst !== 'to') words = words.slice(1)
  const first = words[0]
  if (words.length > 1 && first !== undefined && ARTICLES.includes(first) && targetFirst !== first)
    words = words.slice(1)
  return words.join(' ')
}
