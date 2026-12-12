import { describe, expect, it } from 'vitest'
import {
  compactKey,
  contractionVariants,
  expandContractions,
  normalizeAnswer,
  normalizeKey,
  numberToWords,
  stripLeadingMarkers,
} from './normalize.js'

describe('normalizeKey (BR-NORM-01)', () => {
  it.each([
    ['soft hyphen', 'con\u00ADsider', 'consider'],
    ['zero-width characters', 'con\u200Bsi\u200Dder\uFEFF', 'consider'],
    ['NBSP becomes a space', 'give\u00A0up', 'give up'],
    ['ligatures (NFKC)', 'ﬁnal ﬂow', 'final flow'],
    ['lowercase', 'Consider', 'consider'],
    ['Latin accents', 'Café résumé naïve', 'cafe resume naive'],
    ['Cyrillic stress marks', 'рассма́тривать', 'рассматривать'],
    ['grave stress mark', 'что̀', 'что'],
    ['ё → е', 'Ёлка, всё', 'елка, все'],
    ['й kept', 'край', 'край'],
    ['typographic apostrophes', 'don’t ‘n’ it′s', "don't 'n' it's"],
    ['acute accent as apostrophe', 'don\u00B4t', "don't"],
    ['dashes', 'well–known — x‐y‑z', 'well-known - x-y-z'],
    ['surrounding quotes and punctuation', '«“consider.”»', 'consider'],
    ['brackets and ellipsis', '(give up…)', 'give up'],
    ['question and exclamation', '¿what?!', '¿what'],
    ['collapse whitespace', '  look   forward\tto  ', 'look forward to'],
    ['inner punctuation kept', 'e.g. x', 'e.g. x'],
  ])('%s', (_label, input, expected) => {
    expect(normalizeKey(input)).toBe(expected)
  })

  it('keeps a trailing possessive apostrophe', () => {
    expect(normalizeKey("students'")).toBe("students'")
  })
})

describe('compactKey (BR-NORM-02)', () => {
  it.each([
    ['well-known', 'well known'],
    ['e-mail', 'email'],
    ["o'clock", 'oclock'],
    ['Well–Known', 'wellknown'],
  ])('%s = %s', (a, b) => {
    expect(compactKey(a)).toBe(compactKey(b))
  })
})

describe('normalizeAnswer (BR-NORM-03/04)', () => {
  it('removes punctuation, treats hyphens as spaces, keeps intra-word apostrophes', () => {
    expect(normalizeAnswer('Well-known, isn’t it?!', 'en')).toBe("well known isn't it")
  })

  it('drops apostrophes at word edges', () => {
    expect(normalizeAnswer("'tis the students' book", 'en')).toBe('tis the students book')
  })

  it('maps Latin homoglyphs inside Cyrillic words only', () => {
    expect(normalizeAnswer('кoшкa', 'ru')).toBe('кошка')
    expect(normalizeAnswer('cat', 'ru')).toBe('cat')
    expect(normalizeAnswer('кoшкa', 'en')).toBe('кoшкa')
  })

  it('removes stress marks and ё in Russian answers', () => {
    expect(normalizeAnswer('Рассмотре́ть всё', 'ru')).toBe('рассмотреть все')
  })

  it('expands numbers to words', () => {
    expect(normalizeAnswer('2 cats', 'en')).toBe('two cats')
    expect(normalizeAnswer('21', 'en')).toBe('twenty one')
    expect(normalizeAnswer('twenty-one', 'en')).toBe('twenty one')
    expect(normalizeAnswer('2 кошки', 'ru')).toBe('два кошки')
    expect(normalizeAnswer('the 1st day', 'en')).toBe('the first day')
  })
})

describe('numberToWords (BR-NORM-04)', () => {
  it.each([
    ['0', 'en', 'zero'],
    ['13', 'en', 'thirteen'],
    ['40', 'en', 'forty'],
    ['99', 'en', 'ninety nine'],
    ['100', 'en', 'hundred'],
    ['100', 'ru', 'сто'],
    ['47', 'ru', 'сорок семь'],
    ['11', 'ru', 'одиннадцать'],
    ['1st', 'en', 'first'],
    ['2nd', 'en', 'second'],
    ['3rd', 'en', 'third'],
    ['12th', 'en', 'twelfth'],
    ['20th', 'en', 'twentieth'],
    ['22nd', 'en', 'twenty second'],
    ['30th', 'en', 'thirtieth'],
    ['31st', 'en', 'thirty first'],
  ] as const)('%s (%s) → %s', (token, lang, expected) => {
    expect(numberToWords(token, lang)).toBe(expected)
  })

  it.each([['101'], ['32nd'], ['0th'], ['abc'], ['1234']])('%s is not converted', (token) => {
    expect(numberToWords(token, 'en')).toBeNull()
  })

  it('does not convert Russian ordinals', () => {
    expect(numberToWords('1st', 'ru')).toBeNull()
  })
})

describe('contractions (BR-NORM-05)', () => {
  it.each([
    ["don't", 'do not'],
    ["can't", 'cannot'],
    ["won't", 'will not'],
    ["shan't", 'shall not'],
    ["i'm", 'i am'],
    ["they're", 'they are'],
    ["it's", 'it is'],
    ["what's", 'what is'],
    ["we'll", 'we will'],
    ["i've", 'i have'],
    ["she'd", 'she would'],
  ])('%s → %s', (short, long) => {
    expect(expandContractions(short)).toBe(long)
    expect(contractionVariants(short)).toEqual([short, long])
  })

  it("does not expand possessive 's", () => {
    expect(expandContractions("john's book")).toBe("john's book")
    expect(expandContractions("one's mind")).toBe("one's mind")
  })

  it('returns one variant when there is nothing to expand', () => {
    expect(contractionVariants('do not')).toEqual(['do not'])
  })
})

describe('stripLeadingMarkers (BR-NORM-06)', () => {
  it.each([
    ['to consider', 'consider', 'consider'],
    ['a dog', 'dog', 'dog'],
    ['the surroundings', 'surroundings', 'surroundings'],
    ['to the end', 'end', 'end'],
    ['few', 'a few', 'few'],
    ['a few', 'a few', 'a few'],
    ['a little', 'little', 'little'],
    ['to', 'to', 'to'],
    ['to be', 'to be', 'to be'],
    ['an apple', 'apple', 'apple'],
  ])('%s (target %s) → %s', (answer, target, expected) => {
    expect(stripLeadingMarkers(answer, target)).toBe(expected)
  })
})
