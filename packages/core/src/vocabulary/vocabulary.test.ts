import { describe, expect, it } from 'vitest'
import {
  deriveLifecycle,
  filterAndSortWords,
  matchesSearch,
  prepareTranslationText,
  prepareWordText,
  snapshotTranslations,
  type ListableWord,
  type SnapshotEntry,
} from './vocabulary.js'

describe('prepareWordText (BR-VOC-01, API_SPEC §9)', () => {
  it('tidies the display text and computes identity keys', () => {
    expect(prepareWordText('  Well-known \n')).toEqual({
      ok: true,
      value: { text: 'Well-known', norm: 'well-known', compact: 'wellknown', wordCount: 1 },
    })
    const spaced = prepareWordText('well   known')
    expect(spaced).toMatchObject({
      ok: true,
      value: { text: 'well known', compact: 'wellknown', wordCount: 2 },
    })
    expect(prepareWordText('look forward to')).toMatchObject({ value: { wordCount: 3 } })
  })

  it('rejects empty, too long and too many words', () => {
    expect(prepareWordText('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(prepareWordText('"…"')).toEqual({ ok: false, reason: 'empty' })
    expect(prepareWordText('a'.repeat(80))).toMatchObject({ ok: true })
    expect(prepareWordText('a'.repeat(81))).toEqual({ ok: false, reason: 'too_long' })
    expect(prepareWordText('a b c d e f g h')).toMatchObject({ ok: true })
    expect(prepareWordText('a b c d e f g h i')).toEqual({ ok: false, reason: 'too_many_words' })
  })
})

describe('prepareTranslationText', () => {
  it('keeps stress marks for display and strips them in the key', () => {
    expect(prepareTranslationText(' рассма́тривать ')).toEqual({
      ok: true,
      value: { text: 'рассма́тривать', norm: 'рассматривать' },
    })
    expect(prepareTranslationText('ёлка')).toMatchObject({ value: { norm: 'елка' } })
  })

  it('rejects empty and longer than 120 characters', () => {
    expect(prepareTranslationText(' ')).toEqual({ ok: false, reason: 'empty' })
    expect(prepareTranslationText('я'.repeat(120))).toMatchObject({ ok: true })
    expect(prepareTranslationText('я'.repeat(121))).toEqual({ ok: false, reason: 'too_long' })
  })
})

describe('snapshotTranslations (BR-VOC-04)', () => {
  const tr = (...texts: string[]) => texts.map((text) => ({ text }))
  const entries: SnapshotEntry[] = [
    {
      pos: 'noun',
      senses: [
        { gloss: 'A demand.', hint: null, translations: tr('a1', 'a2', 'a3', 'a4', 'a5') },
        { gloss: null, hint: 'statement', translations: tr('а́1', 'b1') },
      ],
    },
    { pos: 'verb', senses: [{ gloss: 'To demand.', hint: null, translations: tr('v1', 'b1', '  ') }] },
  ]

  it('takes at most 4 per sense, dedups by normalized text, keeps order, POS and gloss (hint as fallback)', () => {
    expect(snapshotTranslations(entries)).toEqual([
      { text: 'a1', textNorm: 'a1', pos: 'noun', senseGloss: 'A demand.' },
      { text: 'a2', textNorm: 'a2', pos: 'noun', senseGloss: 'A demand.' },
      { text: 'a3', textNorm: 'a3', pos: 'noun', senseGloss: 'A demand.' },
      { text: 'a4', textNorm: 'a4', pos: 'noun', senseGloss: 'A demand.' },
      { text: 'а́1', textNorm: 'а1', pos: 'noun', senseGloss: 'statement' },
      { text: 'b1', textNorm: 'b1', pos: 'noun', senseGloss: 'statement' },
      { text: 'v1', textNorm: 'v1', pos: 'verb', senseGloss: 'To demand.' },
    ])
  })

  it('a duplicate does not use up the per-sense cap', () => {
    const e: SnapshotEntry[] = [
      { pos: 'noun', senses: [{ gloss: 'g', hint: null, translations: tr('x', 'X', 'y', 'z', 'w', 'q') }] },
    ]
    expect(snapshotTranslations(e).map((t) => t.text)).toEqual(['x', 'y', 'z', 'w'])
  })

  it('filters by the selected parts of speech; no list means all, an empty list none', () => {
    expect(snapshotTranslations(entries, ['verb']).map((t) => t.text)).toEqual(['v1', 'b1'])
    expect(snapshotTranslations(entries)).toHaveLength(7)
    expect(snapshotTranslations(entries, [])).toEqual([])
    expect(snapshotTranslations(entries, ['adj'])).toEqual([])
  })
})

describe('deriveLifecycle (BR-VOC-06/07)', () => {
  it('suspended wins; no active translation means needs translation', () => {
    expect(deriveLifecycle('active', 2)).toBe('active')
    expect(deriveLifecycle('active', 0)).toBe('needs_translation')
    expect(deriveLifecycle('suspended', 0)).toBe('suspended')
  })
})

describe('filterAndSortWords', () => {
  const word = (id: number, text: string, extra: Partial<ListableWord> = {}): ListableWord => ({
    id,
    text,
    textNorm: text.toLowerCase(),
    textCompact: text.toLowerCase().replace(/[-' ]/g, ''),
    lifecycle: 'active',
    learning: 'new',
    translationNorms: [],
    nextDueAt: null,
    mistakes: 0,
    createdAt: new Date(2026, 0, id),
    ...extra,
  })
  const words = [
    word(1, 'consider', {
      translationNorms: ['рассматривать'],
      learning: 'learning',
      nextDueAt: new Date(5),
    }),
    word(2, 'Well-known', { translationNorms: ['известный'], mistakes: 3 }),
    word(3, 'apple', { lifecycle: 'suspended', nextDueAt: new Date(2), mistakes: 3 }),
    word(4, 'claim', { lifecycle: 'needs_translation' }),
  ]
  const ids = (q: Parameters<typeof filterAndSortWords>[1]) => filterAndSortWords(words, q).map((w) => w.id)

  it('sorts newest first by default, alphabetically, by due date (never reviewed last), by mistakes', () => {
    expect(ids({})).toEqual([4, 3, 2, 1])
    expect(ids({ sort: 'alpha' })).toEqual([3, 4, 1, 2])
    expect(ids({ sort: 'due_asc' })).toEqual([3, 1, 4, 2])
    expect(ids({ sort: 'mistakes_desc' })).toEqual([3, 2, 4, 1])
  })

  it('filters by lifecycle and learning', () => {
    expect(ids({ lifecycle: 'needs_translation' })).toEqual([4])
    expect(ids({ learning: 'learning' })).toEqual([1])
    expect(ids({ lifecycle: 'active', learning: 'new' })).toEqual([2])
  })

  it('searches English (also by compact key) and Russian (stress marks, ё ignored)', () => {
    expect(ids({ search: 'CON' })).toEqual([1])
    expect(ids({ search: 'well known' })).toEqual([2])
    expect(ids({ search: 'wellkn' })).toEqual([2])
    expect(ids({ search: 'изве́стн' })).toEqual([2])
    expect(ids({ search: '  ' })).toHaveLength(4)
    expect(matchesSearch(words[0]!, '...')).toBe(true)
    expect(matchesSearch(words[0]!, '«»')).toBe(true)
    expect(matchesSearch(words[0]!, 'ё')).toBe(false)
  })
})
