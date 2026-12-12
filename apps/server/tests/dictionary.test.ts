import { fileURLToPath } from 'node:url'
import { rebuildDictionary } from '@el/dictionary-import'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, HOST, type TestContext } from './helpers.js'

const FIXTURE = fileURLToPath(
  new URL('../../../packages/dictionary-import/fixtures/kaikki-en-sample.jsonl', import.meta.url),
)

let ctx: TestContext
beforeAll(async () => {
  ctx = await createTestApp()
  await rebuildDictionary(ctx.db.pool, {
    kaikkiEn: { path: FIXTURE, version: 'fixture', sourceUrl: 'https://example.test/kaikki' },
  })
})
afterAll(async () => {
  await ctx.app.close()
  await ctx.db.close()
})

async function lookup(q: string, extra = '') {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/api/dictionary/lookup?q=${encodeURIComponent(q)}${extra}`,
    headers: HOST,
  })
  return res
}
const summary = async (q: string, extra = '') =>
  (await lookup(q, extra))
    .json()
    .matches.map(
      (m: { headword: string; matchType: string; entries: { pos: string }[] }) =>
        `${m.matchType}:${m.headword}:${m.entries.map((e) => e.pos).join('+')}`,
    )

describe('GET /api/dictionary/lookup (BR-DICT-03)', () => {
  it('exact match with all parts of speech, senses, translations and examples', async () => {
    const res = await lookup('claim')
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body).toMatchObject({ query: 'claim', suggestions: [], userWord: null })
    expect(body.matches).toHaveLength(1)
    expect(body.matches[0].entries.map((e: { pos: string }) => e.pos)).toEqual(['noun', 'verb'])
    expect(body.matches[0].entries[0]).toEqual({
      pos: 'noun',
      ipa: ['/kleɪm/'],
      tags: [],
      senses: [
        {
          gloss: 'A demand of ownership.',
          hint: null,
          tags: [],
          examples: [],
          translations: [{ text: 'прете́нзия', source: 'kaikki-en' }],
        },
        {
          gloss: 'A statement believed to be true.',
          hint: null,
          tags: [],
          examples: [],
          translations: [{ text: 'утвержде́ние, заявле́ние', source: 'kaikki-en' }],
        },
      ],
    })
  })

  it('translation-only senses carry their label as hint', async () => {
    const body = (await lookup('consider')).json()
    const last = body.matches[0].entries[0].senses.at(-1)
    expect(last).toMatchObject({ gloss: null, hint: 'hold an opinion', translations: [{ text: 'полага́ть' }] })
  })

  it('form with its own entry: the form first, then the lemma with form tags', async () => {
    const body = (await lookup('considered')).json()
    expect(
      body.matches.map((m: { headword: string; matchType: string }) => [m.headword, m.matchType]),
    ).toEqual([
      ['considered', 'exact'],
      ['consider', 'lemma'],
    ])
    expect(body.matches[1].formTags).toEqual(['participle', 'past'])
  })

  it('inflected form without its own entry', async () => {
    expect(await summary('claims')).toEqual(['lemma:claim:noun+verb'])
  })

  it('spelling variant: colour → color', async () => {
    expect(await summary('colour')).toEqual(['exact:colour:noun', 'variant:color:noun'])
    expect(await summary('color')).toEqual(['exact:color:noun'])
  })

  it('misspelling is never shown; it maps to the correct form (BR-DICT-06)', async () => {
    const body = (await lookup('recieve')).json()
    expect(body.matches).toHaveLength(1)
    expect(body.matches[0]).toMatchObject({
      headword: 'receive',
      matchType: 'variant',
      formTags: ['misspelling'],
    })
  })

  it('multi-word expressions: exact, inflected phrase and phrase lemma', async () => {
    expect(await summary('give up')).toEqual(['exact:give up:verb'])
    expect(await summary('gave up')).toEqual(['lemma:give up:verb'])
    expect(await summary('looked forward to')).toEqual(['phrase_lemma:look forward to:verb'])
    expect(await summary('By the way,')).toEqual(['exact:by the way:phrase'])
  })

  it('compact key: well known = well-known', async () => {
    expect(await summary('well known')).toEqual(['exact:well-known:adj'])
  })

  it('compact-only matches rank after headword and lemma matches', async () => {
    expect(await summary('students')).toEqual(['lemma:student:noun', "exact:Student's:adj"])
  })

  it('lemma matches drop capitalized headwords when a lower-case one exists', async () => {
    expect(await summary('better')).toEqual(['lemma:good:adj'])
  })

  it('a query over 80 characters → 422 even when very long', async () => {
    const res = await lookup('a'.repeat(2000))
    expect(res.statusCode).toBe(422)
  })

  it('possessive is also tried without it', async () => {
    expect(await summary("teacher's")).toEqual(['exact:teacher:noun'])
    expect(await summary('teachers’')).toEqual([])
  })

  it('proper noun ranking depends on capitalization and sentence start', async () => {
    expect(await summary('March')).toEqual(['exact:March:name', 'exact:march:verb'])
    expect(await summary('March', '&sentenceStart=true')).toEqual(['exact:march:verb', 'exact:March:name'])
    expect(await summary('march')).toEqual(['exact:march:verb', 'exact:March:name'])
  })

  it('not found returns trigram suggestions', async () => {
    const body = (await lookup('considr')).json()
    expect(body.matches).toEqual([])
    expect(body.suggestions[0]).toMatchObject({ headword: 'consider' })
    expect(body.suggestions.length).toBeLessThanOrEqual(5)
  })

  it('too long → 422 SELECTION_TOO_LONG', async () => {
    const res = await lookup('one two three four five six seven eight nine')
    expect(res.statusCode).toBe(422)
    expect(res.json().code).toBe('SELECTION_TOO_LONG')
  })

  it('nothing to look up → 400', async () => {
    const res = await lookup('123')
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('VALIDATION_ERROR')
  })

  it('missing q → 400', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/dictionary/lookup', headers: HOST })
    expect(res.statusCode).toBe(400)
  })
})

describe('GET /api/dictionary/suggest', () => {
  it('returns headwords by prefix, shortest first, with parts of speech', async () => {
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/dictionary/suggest?q=Cons&limit=5',
      headers: HOST,
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual([
      { headword: 'consider', pos: ['verb'] },
      { headword: 'considered', pos: ['adj'] },
    ])
  })
  it('escapes LIKE wildcards', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/dictionary/suggest?q=%25', headers: HOST })
    expect(res.json()).toEqual([])
  })
  it('validates limit', async () => {
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/dictionary/suggest?q=a&limit=99',
      headers: HOST,
    })
    expect(res.statusCode).toBe(400)
  })
})

describe('GET /api/dictionary/sources and health', () => {
  it('lists the imported source with licence and attribution (BR-DICT-08)', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/dictionary/sources', headers: HOST })
    expect(res.statusCode).toBe(200)
    const [source] = res.json()
    expect(source).toMatchObject({
      code: 'kaikki-en',
      version: 'fixture',
      sourceUrl: 'https://example.test/kaikki',
    })
    expect(source.license).toContain('CC BY-SA 4.0')
    expect(source.attribution).toContain('Wiktionary contributors')
  })
  it('health reports the dictionary as imported', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health', headers: HOST })
    expect(res.json()).toEqual({ status: 'ok', db: 'ok', dictionary: { imported: true } })
  })
  it('lookup before import → 503 DICTIONARY_NOT_IMPORTED', async () => {
    await ctx.db.pool.query('DELETE FROM dictionary_source')
    try {
      const res = await lookup('consider')
      expect(res.statusCode).toBe(503)
      expect(res.json().code).toBe('DICTIONARY_NOT_IMPORTED')
    } finally {
      await rebuildDictionary(ctx.db.pool, {
        kaikkiEn: { path: FIXTURE, version: 'fixture', sourceUrl: 'https://example.test/kaikki' },
      })
    }
  })
})
