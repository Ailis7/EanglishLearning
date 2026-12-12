import { describe, expect, it } from 'vitest'
import {
  phraseLemmaCandidates,
  prepareLookup,
  rankExactGroups,
  userWordKeys,
  type PreparedLookup,
} from './lookup.js'

function ok(raw: string): PreparedLookup {
  const p = prepareLookup(raw)
  if (p.kind !== 'ok') throw new Error(`expected ok for ${raw}`)
  return p
}

describe('prepareLookup (BR-DICT-02/03)', () => {
  it('normalizes the query', () => {
    const p = ok('  “Considered,” ')
    expect(p).toMatchObject({
      query: '“Considered,”',
      norm: 'considered',
      keys: ['considered'],
      capitalized: true,
    })
  })

  it.each([[''], ['   '], ['123'], ['…'], ['слово']])('%j is empty (nothing to look up)', (raw) => {
    expect(prepareLookup(raw).kind).toBe('empty')
  })

  it('rejects more than 8 words or 80 characters', () => {
    expect(prepareLookup('one two three four five six seven eight').kind).toBe('ok')
    expect(prepareLookup('one two three four five six seven eight nine').kind).toBe('too_long')
    expect(prepareLookup('a'.repeat(80)).kind).toBe('ok')
    expect(prepareLookup('a'.repeat(81)).kind).toBe('too_long')
  })

  it('also tries a trailing possessive without it', () => {
    expect(ok("teacher's").keys).toEqual(["teacher's", 'teacher'])
    expect(ok('students’').keys).toEqual(["students'", 'students'])
    expect(ok("it's").keys).toEqual(["it's", 'it'])
  })

  it('builds compact keys', () => {
    expect(ok('well known').compacts).toEqual(['wellknown'])
  })

  it('splits tokens', () => {
    expect(ok('gave  up').tokens).toEqual(['gave', 'up'])
  })
})

describe('phraseLemmaCandidates (BR-DICT-03 step 3)', () => {
  const lemmas: Record<string, string[]> = {
    gave: ['give'],
    looked: ['look'],
    took: ['take'],
    accounts: ['account'],
    leaves: ['leave', 'leaf'],
  }
  const of = (t: string) => lemmas[t] ?? []

  it('substitutes one token', () => {
    expect(phraseLemmaCandidates(['gave', 'up'], of)).toEqual(['give up'])
  })

  it('orders by fewest substitutions, then left to right, then option order', () => {
    expect(phraseLemmaCandidates(['took', 'leaves', 'accounts'], of)).toEqual([
      'take leaves accounts',
      'took leave accounts',
      'took leaf accounts',
      'took leaves account',
      'take leave accounts',
      'take leaf accounts',
      'take leaves account',
      'took leave account',
      'took leaf account',
      'take leave account',
      'take leaf account',
    ])
  })

  it('returns nothing when no token has a lemma', () => {
    expect(phraseLemmaCandidates(['by', 'the', 'way'], of)).toEqual([])
  })

  it('ignores a lemma equal to the token and duplicates', () => {
    expect(
      phraseLemmaCandidates(['up', 'gave'], (t) => (t === 'gave' ? ['give', 'give', 'gave'] : ['up'])),
    ).toEqual(['up give'])
  })

  it('caps the number of candidates at 64 by default', () => {
    const many = (t: string) => Array.from({ length: 4 }, (_, i) => `${t}${i}`)
    const tokens = ['a', 'b', 'c', 'd', 'e', 'f']
    const out = phraseLemmaCandidates(tokens, many)
    expect(out).toHaveLength(64)
    expect(out[0]).toBe('a0 b c d e f')
    expect(phraseLemmaCandidates(tokens, many, 3)).toEqual(['a0 b c d e f', 'a1 b c d e f', 'a2 b c d e f'])
  })
})

describe('rankExactGroups (BR-DICT-03 step 1)', () => {
  const groups = [
    { headword: 'March', sortOrder: 1 },
    { headword: 'march', sortOrder: 2 },
  ]
  it('ranks the proper noun first for a capitalized selection inside a sentence', () => {
    expect(
      rankExactGroups(groups, { capitalized: true, sentenceStart: false }).map((g) => g.headword),
    ).toEqual(['March', 'march'])
  })
  it('ranks the common noun first at the start of a sentence', () => {
    expect(
      rankExactGroups(groups, { capitalized: true, sentenceStart: true }).map((g) => g.headword),
    ).toEqual(['march', 'March'])
  })
  it('ranks the common noun first for a lower-case selection', () => {
    expect(
      rankExactGroups(groups, { capitalized: false, sentenceStart: false }).map((g) => g.headword),
    ).toEqual(['march', 'March'])
  })
  it('keeps source order between equal groups', () => {
    const g = [
      { headword: 'b', sortOrder: 5 },
      { headword: 'a', sortOrder: 5 },
      { headword: 'c', sortOrder: 1 },
    ]
    expect(rankExactGroups(g, { capitalized: false, sentenceStart: false }).map((x) => x.headword)).toEqual([
      'c',
      'a',
      'b',
    ])
  })
})

describe('userWordKeys (BR-DICT-04)', () => {
  it('collects compact keys of the query, headwords and candidates', () => {
    expect(userWordKeys(ok('Gave up'), ['give up', 'Give-up'], ['give up', 'gave upp'])).toEqual([
      'gaveup',
      'giveup',
      'gaveupp',
    ])
  })
})
