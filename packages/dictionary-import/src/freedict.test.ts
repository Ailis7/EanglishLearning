import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { openInput, tarMember, utf8 } from './archive.js'
import { parseTeiEntry, teiEdition, teiEntries, translationDedupKey } from './freedict.js'
import { mergeFreeDictEntry, pickCandidates, type CandidateEntry } from './freedict-merge.js'

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url))

async function* chunked(text: string, size: number): AsyncGenerator<string> {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size)
}
async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const x of it) out.push(x)
  return out
}

describe('FreeDict TEI parsing', () => {
  it('splits a stream into entries regardless of chunk boundaries', async () => {
    const tei = await readFile(fixture('freedict-sample.tei'), 'utf8')
    for (const size of [7, 64, 100_000]) {
      const entries = await collect(teiEntries(chunked(tei, size)))
      expect(entries).toHaveLength(9)
      expect(entries.every((e) => e.startsWith('<entry') && e.endsWith('</entry>'))).toBe(true)
    }
    expect(teiEdition(tei)).toBe('2026.12.07')
  })

  it('parses headword, IPA, POS, sense labels and Russian translations with stress marks', async () => {
    const tei = await readFile(fixture('freedict-sample.tei'), 'utf8')
    const parsed = (await collect(teiEntries(chunked(tei, 1000)))).map(parseTeiEntry)
    const claim = parsed[1]
    expect(claim).toEqual({
      headword: 'claim',
      headwordNorm: 'claim',
      pos: 'noun',
      ipa: ['/kleɪm/'],
      senses: [
        {
          label: 'demand of ownership',
          translations: [
            { text: 'прете́нзия', textNorm: 'претензия' },
            { text: 'притяза́ние', textNorm: 'притязание' },
          ],
        },
        {
          label: 'new statement of truth made about something',
          translations: [{ text: 'утвержде́ние', textNorm: 'утверждение' }],
        },
        {
          label: 'legal right to land',
          translations: [
            { text: 'пра́во', textNorm: 'право' },
            { text: 'прете́нзия', textNorm: 'претензия' },
          ],
        },
      ],
    })
    // Parentheses are kept in the text (BR-TRANS-01 expands them later).
    expect(parsed[2]?.senses[0]?.translations[0]?.text).toBe('претендова́ть (на)')
  })

  it('skips affixes; keeps entries without POS; decodes entities; drops Latin-only translations', async () => {
    const tei = await readFile(fixture('freedict-sample.tei'), 'utf8')
    const parsed = (await collect(teiEntries(chunked(tei, 1000)))).map(parseTeiEntry)
    expect(parsed[0]).toBeNull() // suffix "able"
    expect(parsed[6]).toMatchObject({ headword: 'look forward to', pos: null })
    expect(parsed[7]).toMatchObject({
      headword: 'rock & roll',
      senses: [{ translations: [{ text: 'рок-н-ро́лл' }] }],
    })
    expect(parsed[8]).toMatchObject({ headword: 'Moscow', pos: 'name' })
  })

  it('rejects entries without a headword or Russian translation', () => {
    expect(parseTeiEntry('<entry><form><orth></orth></form></entry>')).toBeNull()
    expect(
      parseTeiEntry(
        '<entry><form><orth>word</orth></form><gramGrp><pos>n</pos></gramGrp>' +
          '<sense><cit type="trans" xml:lang="de"><quote>Wort</quote></cit><sense><def>x</def></sense></sense></entry>',
      ),
    ).toBeNull()
  })

  it('dedup key ignores parentheses, stress marks and case', () => {
    expect(translationDedupKey('Претендова́ть (на)')).toBe(translationDedupKey('претендовать'))
    expect(translationDedupKey('заявля́ть о права́х (на)')).toBe('заявлять о правах')
  })
})

describe('reading the FreeDict release archive', () => {
  it('extracts the .tei member from the xz-compressed tar', async () => {
    const text = (
      await collect(
        utf8(tarMember(await openInput(fixture('freedict-sample.src.tar.xz')), (n) => n.endsWith('.tei'))),
      )
    ).join('')
    expect(text).toBe(await readFile(fixture('freedict-sample.tei'), 'utf8'))
  })

  it('passes a plain .tei file through', async () => {
    const text = (
      await collect(utf8(tarMember(await openInput(fixture('freedict-sample.tei')), () => true)))
    ).join('')
    expect(text.startsWith('<?xml')).toBe(true)
  })
})

const sense = (id: number, gloss: string | null, hints: string[], texts: string[]) => ({
  id,
  entryId: 1,
  gloss,
  hints: new Set(hints),
  keys: new Set(texts.map(translationDedupKey)),
})
const fd = (pos: string | null, senses: { label: string | null; texts: string[] }[]) => ({
  headword: 'color',
  headwordNorm: 'color',
  pos,
  ipa: [],
  senses: senses.map((s) => ({
    label: s.label,
    translations: s.texts.map((text) => ({ text, textNorm: text })),
  })),
})

describe('FreeDict merge (DATABASE.md §2)', () => {
  const noun = (): CandidateEntry => ({
    id: 1,
    pos: 'noun',
    senses: [
      sense(
        10,
        'The spectral composition of visible light.',
        ['spectral composition of visible light'],
        ['цвет'],
      ),
      sense(11, 'A standard or banner.', ['standard or banner'], ['знамя']),
    ],
  })

  it('adds translations to the sense with the same translation-table label; skips known ones', () => {
    const actions = mergeFreeDictEntry(
      fd('noun', [{ label: 'Standard or banner', texts: ['флаг', 'знамя', 'цвет'] }]),
      [noun()],
    )
    expect(actions).toEqual([
      { kind: 'add', senseId: 11, text: 'флаг', textNorm: 'флаг', hint: 'Standard or banner' },
    ])
  })

  it('falls back to definition matching, then to a translation-only sense', () => {
    const actions = mergeFreeDictEntry(
      fd('noun', [
        { label: 'visible light composition', texts: ['колер'] },
        { label: 'interest in a selective area', texts: ['колорит'] },
      ]),
      [noun()],
    )
    expect(actions).toEqual([
      { kind: 'add', senseId: 10, text: 'колер', textNorm: 'колер', hint: 'visible light composition' },
      {
        kind: 'new-sense',
        entryId: 1,
        label: 'interest in a selective area',
        translations: [{ text: 'колорит', textNorm: 'колорит' }],
      },
    ])
  })

  it('deduplicates across the parts of speech of the headword', () => {
    const verb: CandidateEntry = {
      id: 2,
      pos: 'verb',
      senses: [{ ...sense(20, 'To paint.', [], ['красить']), entryId: 2 }],
    }
    const entry = fd('verb', [{ label: 'become red', texts: ['краснеть', 'цвет'] }])
    const candidates = pickCandidates(entry, [noun(), verb])
    expect(candidates.map((c) => c.id)).toEqual([2])
    expect(mergeFreeDictEntry(entry, candidates, [noun(), verb])).toEqual([
      { kind: 'add', senseId: 20, text: 'краснеть', textNorm: 'краснеть', hint: 'become red' },
    ])
  })

  it('creates an entry for a headword or part of speech Kaikki does not have', () => {
    const entry = fd('adv', [{ label: null, texts: ['x'] }])
    expect(pickCandidates(entry, [noun()])).toEqual([])
    expect(mergeFreeDictEntry(entry, [])).toEqual([{ kind: 'new-entry', entry }])
  })

  it('phrases and entries without POS merge into any entry with the headword', () => {
    expect(pickCandidates(fd(null, []), [noun()])).toHaveLength(1)
    expect(pickCandidates(fd('phrase', []), [noun()])).toHaveLength(1)
    expect(pickCandidates(fd('verb', []), [noun()])).toHaveLength(0)
  })

  it('an unlabelled FreeDict sense goes to the first sense with translations', () => {
    expect(mergeFreeDictEntry(fd('noun', [{ label: null, texts: ['окраска'] }]), [noun()])).toEqual([
      { kind: 'add', senseId: 10, text: 'окраска', textNorm: 'окраска', hint: null },
    ])
  })
})

describe('FreeDict merge: new entries', () => {
  it('no new entry when Kaikki has the headword under another part of speech', () => {
    const noun: CandidateEntry = { id: 1, pos: 'noun', senses: [sense(10, 'Colour.', [], ['цвет'])] }
    expect(
      mergeFreeDictEntry(fd('verb', [{ label: 'become red', texts: ['краснеть'] }]), [], [noun]),
    ).toEqual([])
  })

  it('a new entry keeps each translation once', () => {
    const entry = fd('verb', [
      { label: 'become red', texts: ['краснеть', 'алеть'] },
      { label: 'blush', texts: ['краснеть'] },
    ])
    expect(mergeFreeDictEntry(entry, [], [])).toEqual([
      {
        kind: 'new-entry',
        entry: {
          ...entry,
          senses: [
            {
              label: 'become red',
              translations: [
                { text: 'краснеть', textNorm: 'краснеть' },
                { text: 'алеть', textNorm: 'алеть' },
              ],
            },
          ],
        },
      },
    ])
  })
})
