import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { transformKaikkiRussianEntry } from './kaikki-ru.js'

const lines = async () =>
  (await readFile(fileURLToPath(new URL('../fixtures/kaikki-ru-sample.jsonl', import.meta.url)), 'utf8'))
    .split('\n')
    .filter((l) => l.startsWith('{"'))
    .map((l) => transformKaikkiRussianEntry(JSON.parse(l)))

describe('Kaikki Russian forms (D7, BR-EVAL-05)', () => {
  it('maps conjugation cells to the lemma and the head-line partner to an aspect pair', async () => {
    const [verb] = await lines()
    expect(verb?.lemmaNorm).toBe('рассматривать')
    expect(verb?.forms).toEqual([
      { formNorm: 'рассмотреть', lemmaNorm: 'рассматривать', kind: 'aspect_pair', tags: ['perfective'] },
      {
        formNorm: 'рассматривающий',
        lemmaNorm: 'рассматривать',
        kind: 'inflection',
        tags: ['active', 'participle', 'present'],
      },
      {
        formNorm: 'рассматриваю',
        lemmaNorm: 'рассматривать',
        kind: 'inflection',
        tags: ['first-person', 'present', 'singular'],
      },
      {
        formNorm: 'рассматривал',
        lemmaNorm: 'рассматривать',
        kind: 'inflection',
        tags: ['masculine', 'past', 'singular'],
      },
    ])
  })

  it('uses form-of senses of inflected forms, not of derived words', async () => {
    const all = await lines()
    expect(all[2]?.forms).toEqual([
      {
        formNorm: 'рассмотрел',
        lemmaNorm: 'рассмотреть',
        kind: 'inflection',
        tags: ['indicative', 'masculine', 'past', 'perfective', 'singular'],
      },
    ])
    expect(all[4]?.forms).toEqual([]) // палочка: diminutive of палка
  })

  it('declensions: drops old-orthography cells and derived words', async () => {
    const all = await lines()
    expect(all[3]?.forms.map((f) => f.formNorm)).toEqual(['окрестности', 'окрестностях'])
  })

  it('lemmas: pre-reform spellings, affixes and other languages are skipped; obsolete words are kept', async () => {
    const all = await lines()
    expect(all[6]).toEqual({ lemmaNorm: null, forms: [] }) // котъ
    expect(all[7]?.lemmaNorm).toBe('живот')
    // BR-EVAL-07: the Russian lexicon has no tag exclusions.
    expect(all[8]?.lemmaNorm).toBe('вельми')
    expect(all[9]?.lemmaNorm).toBeNull() // suffix
    expect(all[10]?.lemmaNorm).toBeNull() // German
  })
})
