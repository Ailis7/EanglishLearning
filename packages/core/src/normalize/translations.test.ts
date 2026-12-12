import { describe, expect, it } from 'vitest'
import { expandParentheses, expandTranslation, splitTopLevel } from './translations.js'

describe('splitTopLevel (BR-TRANS-01)', () => {
  it('splits on ; and , outside parentheses', () => {
    expect(splitTopLevel('считать; думать, полагать (что, как)')).toEqual([
      'считать',
      'думать',
      'полагать (что, как)',
    ])
  })
  it('drops empty parts', () => {
    expect(splitTopLevel(' a ;; b , ')).toEqual(['a', 'b'])
  })
})

describe('expandParentheses (BR-TRANS-01)', () => {
  it('drops or keeps each group', () => {
    expect(expandParentheses('претендовать (на)').map((s) => s.replace(/\s+/g, ' ').trim())).toEqual([
      'претендовать на',
      'претендовать',
    ])
  })
  it('caps the number of combinations', () => {
    expect(expandParentheses('(a) (b) (c) (d) e')).toHaveLength(8)
  })
  it('returns the text unchanged without parentheses', () => {
    expect(expandParentheses('x')).toEqual(['x'])
  })
})

describe('expandTranslation (BR-TRANS-01/02)', () => {
  it('lists and parentheses', () => {
    expect(expandTranslation('претендова́ть (на); утвержда́ть', 'ru')).toEqual([
      'претендовать на',
      'претендовать',
      'утверждать',
    ])
  })

  it('removes Russian placeholders and a dangling preposition', () => {
    expect(expandTranslation('заботиться о ком-л.', 'ru')).toEqual(['заботиться о', 'заботиться'])
    expect(expandTranslation('убеждать кого-либо', 'ru')).toEqual(['убеждать'])
    expect(expandTranslation('думать о чём-нибудь', 'ru')).toEqual(['думать о', 'думать'])
  })

  it('keeps a final preposition when no placeholder was removed', () => {
    expect(expandTranslation('ждать с', 'ru')).toEqual(['ждать с'])
    expect(expandTranslation('look forward to', 'en')).toEqual(['look forward to'])
  })

  it('removes English placeholders', () => {
    expect(expandTranslation('look forward to sth', 'en')).toEqual(['look forward to', 'look forward'])
    expect(expandTranslation('give sb up', 'en')).toEqual(['give up'])
    expect(expandTranslation('remind someone of something', 'en')).toEqual(['remind of', 'remind'])
  })

  it("expands one's to any possessive pronoun", () => {
    const v = expandTranslation("make up one's mind", 'en')
    expect(v).toContain('make up mind')
    expect(v).toContain('make up my mind')
    expect(v).toContain('make up their mind')
    expect(v).toContain("make up one's mind")
  })

  it("possessive placeholders work like one's and leave no stray s", () => {
    const v = expandTranslation("get on sb's nerves", 'en')
    expect(v).toContain('get on nerves')
    expect(v).toContain('get on my nerves')
    expect(v).toContain("get on one's nerves")
    expect(v.some((x) => / s /.test(x))).toBe(false)
    expect(expandTranslation("make up one's mind", 'en')).not.toContain('make up one is mind')
  })

  it('a translation that is only a placeholder keeps its text', () => {
    expect(expandTranslation('something', 'en')).toEqual(['something'])
    expect(expandTranslation('someone', 'en')).toEqual(['someone'])
    expect(expandTranslation('что-либо', 'ru')).toEqual(['что либо'])
    expect(expandTranslation('кто-нибудь', 'ru')).toEqual(['кто нибудь'])
  })

  it('adds contraction expansions for English', () => {
    expect(expandTranslation("don't mention it", 'en')).toEqual(["don't mention it", 'do not mention it'])
  })

  it('ignores empty input', () => {
    expect(expandTranslation(' ; ', 'ru')).toEqual([])
  })
})
