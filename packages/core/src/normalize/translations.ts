import { contractionVariants, normalizeAnswer, normalizeKey, type Lang } from './normalize.js'

/** Splits on `;` and `,` outside parentheses (BR-TRANS-01). */
export function splitTopLevel(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++
    else if ((ch === ')' || ch === ']') && depth > 0) depth--
    if ((ch === ';' || ch === ',') && depth === 0) {
      parts.push(current)
      current = ''
    } else current += ch
  }
  parts.push(current)
  return parts.map((p) => p.trim()).filter((p) => p !== '')
}

const MAX_PAREN_GROUPS = 3

/**
 * BR-TRANS-01 parentheses: each group is either dropped or kept without the brackets
 * (`претендовать (на)` → `претендовать`, `претендовать на`). Beyond 3 groups the remaining ones are kept.
 */
export function expandParentheses(text: string): string[] {
  const groups = [...text.matchAll(/\(([^()]*)\)/g)]
  if (groups.length === 0) return [text]
  const n = Math.min(groups.length, MAX_PAREN_GROUPS)
  const out: string[] = []
  for (let mask = 0; mask < 1 << n; mask++) {
    let i = 0
    const s = text.replace(/\(([^()]*)\)/g, (_m, inner: string) => {
      const drop = i < n && (mask & (1 << i)) !== 0
      i++
      return drop ? ' ' : ` ${inner} `
    })
    out.push(s)
  }
  return out
}

// After normalizeKey: ё is е, so чём matches as чем.
const RU_PLACEHOLDER =
  /(?:^|\s)(?:кто|что|кого|чего|кому|чему|кем|чем|ком)-(?:л\.?|либо|нибудь)(?=\s|$|[.,;:])/gu
const EN_PLACEHOLDER = /\b(?:sb|sth|someone|something)\b/g
// Possessive placeholders stand for any possessive pronoun (BR-TRANS-01: one's).
const ONES = /\b(?:one|someone|somebody|sb)'s\b/g
const POSSESSIVES = ['my', 'your', 'his', 'her', 'its', 'our', 'their']

const RU_PREPOSITIONS = new Set([
  'о',
  'об',
  'обо',
  'в',
  'во',
  'на',
  'с',
  'со',
  'к',
  'ко',
  'у',
  'от',
  'до',
  'за',
  'из',
  'по',
  'для',
  'про',
  'при',
  'над',
  'под',
  'перед',
  'через',
  'без',
])
const EN_PREPOSITIONS = new Set([
  'to',
  'of',
  'for',
  'on',
  'in',
  'at',
  'with',
  'about',
  'from',
  'into',
  'onto',
  'by',
  'upon',
])

/** BR-TRANS-01 placeholders: removed; `one's` also stands for any possessive pronoun. */
function expandPlaceholders(text: string, lang: Lang): string[] {
  const key = normalizeKey(text, lang)
  if (lang === 'ru') {
    const stripped = key.replace(RU_PLACEHOLDER, ' ').trim()
    // A translation that is only a placeholder ("что-либо") is a word in its own right.
    if (stripped === '') return [key]
    return withTrailingPreposition(stripped, stripped !== key, RU_PREPOSITIONS)
  }
  const variants: string[] = []
  const bases = /\b(?:one|someone|somebody|sb)'s\b/.test(key)
    ? [
        key.replace(ONES, ' '),
        ...POSSESSIVES.map((p) => key.replace(ONES, p)),
        key.replace(/\b(?:someone|somebody|sb)'s\b/g, "one's"),
      ]
    : [key]
  for (const base of bases) {
    const stripped = base.replace(EN_PLACEHOLDER, ' ').replace(/\s+/g, ' ').trim()
    if (stripped === '') {
      variants.push(base)
      continue
    }
    variants.push(...withTrailingPreposition(stripped, stripped !== base, EN_PREPOSITIONS))
  }
  return variants
}

/** A variant may also end without a preposition left dangling after a placeholder was removed. */
function withTrailingPreposition(text: string, placeholderRemoved: boolean, preps: Set<string>): string[] {
  const t = text.replace(/\s+/g, ' ').trim()
  if (!placeholderRemoved) return [t]
  const words = t.split(' ')
  const last = words[words.length - 1]
  if (words.length > 1 && last !== undefined && preps.has(last)) return [t, words.slice(0, -1).join(' ')]
  return [t]
}

/**
 * BR-TRANS-01/02: expands a translation string (or the canonical English target) into its accepted variants,
 * each in `normalizeAnswer` form. Order: first-listed variant first; duplicates removed.
 */
export function expandTranslation(text: string, lang: Lang): string[] {
  const out = new Set<string>()
  for (const part of splitTopLevel(text)) {
    for (const p of expandParentheses(part)) {
      for (const v of expandPlaceholders(p, lang)) {
        const norm = normalizeAnswer(v, lang)
        if (norm === '') continue
        if (lang === 'en') for (const c of contractionVariants(norm)) out.add(c)
        else out.add(norm)
      }
    }
  }
  return [...out]
}
