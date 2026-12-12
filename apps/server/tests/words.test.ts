import { fileURLToPath } from 'node:url'
import { rebuildDictionary } from '@el/dictionary-import'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, HOST, resetDb, type TestContext } from './helpers.js'

// Phase 3: personal vocabulary (BR-VOC, API_SPEC §5) against the Kaikki fixture dictionary.
const FIXTURE = fileURLToPath(
  new URL('../../../packages/dictionary-import/fixtures/kaikki-en-sample.jsonl', import.meta.url),
)
const NOW = new Date('2026-12-12T10:00:00.000Z')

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
beforeEach(async () => {
  await resetDb(ctx.db)
  ctx.clock.set(NOW)
})

const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: HOST,
    ...(payload === undefined ? {} : { payload: payload as object }),
  })
const sql = async <T extends object>(text: string, params: unknown[] = []) =>
  (await ctx.db.pool.query<T>(text, params)).rows

async function add(body: Record<string, unknown>) {
  const res = await call('POST', '/api/words', body)
  return { status: res.statusCode, body: res.json() }
}
const addConsider = () => add({ text: 'consider', dictionarySelection: { headword: 'consider' } })

async function readingSession(fingerprint = 'fp-1', fileName = 'book.pdf') {
  const [row] = await sql<{ id: number }>(
    `INSERT INTO reading_session (pdf_fingerprint, file_name, page_count, file_size) VALUES ($1, $2, 100, 1000)
     RETURNING id`,
    [fingerprint, fileName],
  )
  return row!.id
}

/** Puts a word's ru_en card into a reviewed state (practice arrives in Phase 5). */
async function review(wordId: number, stability: number, lastReviewAt: Date, dueAt: Date) {
  await sql(
    `UPDATE card SET state = 2, schedule_status = 'review', stability = $2, difficulty = 5, reps = 3, lapses = 1,
       scheduled_days = 10, last_review_at = $3, due_at = $4 WHERE user_word_id = $1 AND direction = 'ru_en'`,
    [wordId, stability, lastReviewAt, dueAt],
  )
}

describe('POST /api/words: add (BR-VOC-03/04/06/09)', () => {
  it('creates the word with two New cards and the dictionary snapshot of the chosen headword', async () => {
    const { status, body } = await addConsider()
    expect(status).toBe(201)
    expect(body.created).toBe(true)
    expect(body.occurrenceAdded).toBeUndefined()
    const w = body.word
    expect(w).toMatchObject({ text: 'consider', lifecycle: 'active', learning: 'new', ipa: '/kənˈsɪdə/' })
    expect(w.translations.map((t: { text: string }) => t.text)).toEqual([
      'рассма́тривать',
      'рассмотре́ть',
      'обду́мывать',
      'счита́ть',
      'полага́ть',
    ])
    expect(w.translations[0]).toMatchObject({
      pos: 'verb',
      senseGloss: 'To think about seriously.',
      origin: 'dictionary',
      isActive: true,
      ordinal: 0,
    })
    // A translation-only sense keeps its label as the gloss.
    expect(w.translations[4].senseGloss).toBe('hold an opinion')
    expect(w.cards).toEqual([
      expect.objectContaining({
        direction: 'ru_en',
        state: 'new',
        stability: 0,
        retrievability: null,
        reps: 0,
      }),
      expect.objectContaining({
        direction: 'en_ru',
        state: 'new',
        stability: 0,
        retrievability: null,
        reps: 0,
      }),
    ])
    const cards = await sql<Record<string, unknown>>(
      'SELECT direction, state, schedule_status, stability, difficulty, due_at, last_review_at, fsrs_model FROM card',
    )
    expect(cards).toHaveLength(2)
    for (const c of cards)
      expect(c).toMatchObject({
        state: 0,
        schedule_status: 'new',
        stability: 0,
        difficulty: 0,
        due_at: NOW,
        last_review_at: null,
        fsrs_model: 'FSRS-6',
      })
  })

  it('snapshot uses only the selected parts of speech; "(на)" and qualifiers are kept as in the dictionary', async () => {
    const { body } = await add({ text: 'claim', dictionarySelection: { headword: 'claim', pos: ['verb'] } })
    expect(body.word.translations.map((t: { text: string; pos: string }) => `${t.pos}:${t.text}`)).toEqual([
      'verb:претендова́ть (на)',
      'verb:сдать',
    ])
    // No part of speech selected: nothing is copied (the word needs a translation).
    const none = await add({ text: 'weigh', dictionarySelection: { headword: 'weigh', pos: [] } })
    expect(none.body.word).toMatchObject({ translations: [], lifecycle: 'needs_translation' })
  })

  it('snapshot takes the exact headword only: the form "considered" (adj) has no translations', async () => {
    const { body } = await add({ text: 'considered', dictionarySelection: { headword: 'considered' } })
    expect(body.word.translations).toEqual([])
    expect(body.word.lifecycle).toBe('needs_translation')
  })

  it('a word not in the dictionary is saved as needs translation, or active with own translation', async () => {
    const a = await add({ text: 'zorbify' })
    expect(a.status).toBe(201)
    expect(a.body.word).toMatchObject({ lifecycle: 'needs_translation', ipa: null, translations: [] })
    const b = await add({
      text: 'blorpish',
      dictionarySelection: null,
      translations: [{ text: ' блорпский ' }],
    })
    expect(b.body.word.lifecycle).toBe('active')
    expect(b.body.word.translations).toEqual([
      expect.objectContaining({ text: 'блорпский', origin: 'user', pos: null, ordinal: 0 }),
    ])
  })

  it('own translations follow the snapshot and skip duplicates of it (stress marks ignored)', async () => {
    const { body } = await add({
      text: 'consider',
      dictionarySelection: { headword: 'consider' },
      translations: [{ text: 'считать' }, { text: 'думать' }],
    })
    const texts = body.word.translations.map((t: { text: string; origin: string }) => `${t.origin}:${t.text}`)
    expect(texts.at(-1)).toBe('user:думать')
    expect(texts.filter((t: string) => t.includes('счита'))).toEqual(['dictionary:счита́ть'])
  })

  it('the dictionary selection must be the saved word (compact key)', async () => {
    expect((await add({ text: 'foo', dictionarySelection: { headword: 'consider' } })).status).toBe(400)
    expect((await add({ text: 'well known', dictionarySelection: { headword: 'well-known' } })).status).toBe(
      201,
    )
  })

  it('validates text: empty, too long, too many words, unknown properties', async () => {
    expect((await add({ text: '  ' })).status).toBe(400)
    expect((await add({ text: '!!!' })).status).toBe(400)
    expect((await add({ text: 'a'.repeat(81) })).status).toBe(400)
    expect((await add({ text: 'one two three four five six seven eight nine' })).status).toBe(400)
    expect((await add({ text: 'ok', extra: 1 })).status).toBe(400)
    expect((await add({ text: 'ok', translations: [{ text: 'я'.repeat(121) }] })).status).toBe(400)
    expect(await sql('SELECT id FROM user_word')).toEqual([])
  })
})

describe('POST /api/words: reuse (BR-VOC-01/02)', () => {
  it('re-adding by compact key reuses the word: no new cards, own translations merged', async () => {
    const first = await add({ text: 'well-known', dictionarySelection: { headword: 'well-known' } })
    expect(first.status).toBe(201)
    const again = await add({ text: 'well known', translations: [{ text: 'известный' }] })
    expect(again.status).toBe(200)
    expect(again.body).toMatchObject({ created: false, occurrenceAdded: false })
    expect(again.body.word).toMatchObject({ id: first.body.word.id, text: 'well-known', lifecycle: 'active' })
    expect(again.body.word.translations).toEqual([
      expect.objectContaining({ text: 'известный', origin: 'user' }),
    ])
    expect(await sql('SELECT id FROM user_word')).toHaveLength(1)
    expect(await sql('SELECT id FROM card')).toHaveLength(2)
  })

  it('concurrent adds of the same word create exactly one word and two cards', async () => {
    const results = await Promise.all(
      ['Consider', 'consider', 'consider ', 'CONSIDER', 'consider'].map((text) =>
        add({ text, dictionarySelection: { headword: 'consider' } }),
      ),
    )
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201])
    expect(await sql('SELECT id FROM user_word')).toHaveLength(1)
    expect(await sql('SELECT id FROM card')).toHaveLength(2)
    expect(await sql('SELECT id FROM practice_translation')).toHaveLength(5)
  })

  it('the unique constraint itself rejects a second row with the same compact key', async () => {
    await addConsider()
    await expect(
      sql(
        `INSERT INTO user_word (text, text_norm, text_compact, word_count) VALUES ('con-sider', 'x', 'consider', 1)`,
      ),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('a suspended word stays suspended when re-added; a deactivated translation is re-activated', async () => {
    const { body } = await add({ text: 'zorbify', translations: [{ text: 'зорб' }] })
    const id = body.word.id
    await call('PATCH', `/api/words/${id}`, { lifecycle: 'suspended' })
    await call('PATCH', `/api/words/${id}/translations/${body.word.translations[0].id}`, { isActive: false })
    const again = await add({ text: 'zorbify', translations: [{ text: 'зорб' }] })
    expect(again.body.word.lifecycle).toBe('suspended')
    expect(again.body.word.translations).toEqual([expect.objectContaining({ text: 'зорб', isActive: true })])
  })
})

describe('occurrences (BR-OCC-01/02)', () => {
  const occurrence = (readingSessionId: number, pageNumber = 14) => ({
    readingSessionId,
    pageNumber,
    selectedText: 'considered',
    contextSentence: 'She considered the offer carefully.',
    selectionStart: 4,
    selectionEnd: 14,
  })

  it('stores the occurrence with fingerprint and file name copied from the reading session, once', async () => {
    const rs = await readingSession('fp-abc', 'novel.pdf')
    const first = await add({
      text: 'consider',
      dictionarySelection: { headword: 'consider' },
      occurrence: occurrence(rs),
    })
    expect(first.status).toBe(201)
    expect(first.body.word.occurrences).toEqual({
      total: 1,
      items: [expect.objectContaining({ fileName: 'novel.pdf', pageNumber: 14, selectedText: 'considered' })],
    })
    const same = await add({ text: 'consider', occurrence: occurrence(rs) })
    expect(same.body).toMatchObject({ created: false, occurrenceAdded: false })
    const other = await add({ text: 'consider', occurrence: occurrence(rs, 15) })
    expect(other.body).toMatchObject({ created: false, occurrenceAdded: true })
    const rows = await sql<{ pdf_fingerprint: string }>('SELECT pdf_fingerprint FROM word_occurrence')
    expect(rows).toEqual([{ pdf_fingerprint: 'fp-abc' }, { pdf_fingerprint: 'fp-abc' }])

    const page = await call('GET', `/api/words/${first.body.word.id}/occurrences?limit=1&offset=1`)
    expect(page.json()).toMatchObject({ total: 2, items: [{ pageNumber: 14 }] })
  })

  it('offsets are JavaScript (UTF-16) indexes into the NFC sentence; astral characters work', async () => {
    const rs = await readingSession()
    const sentence = 'For 𝑥 we consider e\u0301tudes.'
    const start = sentence.normalize('NFC').indexOf('consider')
    const res = await add({
      text: 'consider',
      occurrence: {
        readingSessionId: rs,
        pageNumber: 1,
        selectedText: 'consider',
        contextSentence: sentence,
        selectionStart: start,
        selectionEnd: start + 8,
      },
    })
    expect(res.status).toBe(201)
    const o = res.body.word.occurrences.items[0]
    expect(o.contextSentence).toBe(sentence.normalize('NFC'))
    expect(o.contextSentence.slice(o.selectionStart, o.selectionEnd)).toBe('consider')
    // The end of the NFC sentence is the limit: one past it is rejected before the database.
    const nfcLength = sentence.normalize('NFC').length
    const bad = await add({
      text: 'consider',
      occurrence: {
        readingSessionId: rs,
        pageNumber: 2,
        selectedText: 's',
        contextSentence: sentence,
        selectionStart: nfcLength - 1,
        selectionEnd: nfcLength + 1,
      },
    })
    expect(bad.status).toBe(400)
  })

  it('an unknown reading session is 404 and nothing is saved; a selection outside the sentence is 400', async () => {
    const res = await add({ text: 'consider', occurrence: occurrence(999) })
    expect(res.status).toBe(404)
    expect(await sql('SELECT id FROM user_word')).toEqual([])
    const bad = await add({ text: 'consider', occurrence: { ...occurrence(1), selectionEnd: 99 } })
    expect(bad.status).toBe(400)
  })
})

describe('word lifecycle (BR-VOC-07/08/11)', () => {
  it('suspend and re-activate keep the FSRS state', async () => {
    const id = (await addConsider()).body.word.id
    await review(id, 12, new Date('2026-12-10T10:00:00Z'), new Date('2026-12-20T10:00:00Z'))
    const before = await sql('SELECT * FROM card ORDER BY id')
    const suspended = await call('PATCH', `/api/words/${id}`, { lifecycle: 'suspended' })
    expect(suspended.json().lifecycle).toBe('suspended')
    const active = await call('PATCH', `/api/words/${id}`, { lifecycle: 'active' })
    expect(active.json()).toMatchObject({ lifecycle: 'active', learning: 'learning' })
    expect(await sql('SELECT * FROM card ORDER BY id')).toEqual(before)
  })

  it('reset progress returns both cards to New and writes a manual review-log row with the old state', async () => {
    const id = (await addConsider()).body.word.id
    const lastReview = new Date('2026-12-10T10:00:00Z')
    await review(id, 12, lastReview, new Date('2026-12-20T10:00:00Z'))
    const res = await call('POST', `/api/words/${id}/reset`)
    expect(res.statusCode).toBe(200)
    expect(res.json().cards.map((c: { state: string }) => c.state)).toEqual(['new', 'new'])
    const logs = await sql<Record<string, unknown>>(
      `SELECT c.direction, l.rating, l.attempt_id, l.review_time, l.pre_state, l.pre_stability, l.pre_reps,
              l.pre_last_review_at
         FROM review_log l JOIN card c ON c.id = l.card_id ORDER BY c.direction DESC`,
    )
    expect(logs).toEqual([
      {
        direction: 'ru_en',
        rating: 0,
        attempt_id: null,
        review_time: NOW,
        pre_state: 2,
        pre_stability: 12,
        pre_reps: 3,
        pre_last_review_at: lastReview,
      },
      {
        direction: 'en_ru',
        rating: 0,
        attempt_id: null,
        review_time: NOW,
        pre_state: 0,
        pre_stability: 0,
        pre_reps: 0,
        pre_last_review_at: null,
      },
    ])
    const cards = await sql('SELECT state, stability, reps, lapses, last_review_at FROM card')
    for (const c of cards)
      expect(c).toEqual({ state: 0, stability: 0, reps: 0, lapses: 0, last_review_at: null })
  })

  it('editing the text keeps cards; a collision with another word is 409', async () => {
    const id = (await add({ text: 'recieve' })).body.word.id
    await add({ text: 'claim' })
    const cardsBefore = await sql('SELECT id FROM card WHERE user_word_id = $1 ORDER BY id', [id])
    const renamed = await call('PATCH', `/api/words/${id}`, { text: 'receive' })
    expect(renamed.statusCode).toBe(200)
    expect(renamed.json().text).toBe('receive')
    expect(await sql('SELECT id FROM card WHERE user_word_id = $1 ORDER BY id', [id])).toEqual(cardsBefore)
    const collision = await call('PATCH', `/api/words/${id}`, { text: 'Claim' })
    expect(collision.statusCode).toBe(409)
    expect(collision.json().code).toBe('CONFLICT')
    // Changing only the spelling of the same key is allowed.
    expect((await call('PATCH', `/api/words/${id}`, { text: 'Receive' })).statusCode).toBe(200)
    expect((await call('PATCH', `/api/words/${id}`, {})).statusCode).toBe(400)
  })

  it('delete removes the word and everything attached to it', async () => {
    const rs = await readingSession()
    const id = (
      await add({
        text: 'consider',
        dictionarySelection: { headword: 'consider' },
        occurrence: {
          readingSessionId: rs,
          pageNumber: 1,
          selectedText: 'consider',
          contextSentence: 'Consider it.',
          selectionStart: 0,
          selectionEnd: 8,
        },
      })
    ).body.word.id
    await call('POST', `/api/words/${id}/reset`)
    const other = (await add({ text: 'claim' })).body.word.id
    const res = await call('DELETE', `/api/words/${id}`)
    expect(res.statusCode).toBe(204)
    expect((await call('GET', `/api/words/${id}`)).statusCode).toBe(404)
    expect((await call('DELETE', `/api/words/${id}`)).statusCode).toBe(404)
    for (const table of ['practice_translation', 'word_occurrence', 'review_log'])
      expect(await sql(`SELECT id FROM ${table}`)).toEqual([])
    expect(await sql<{ user_word_id: number }>('SELECT DISTINCT user_word_id FROM card')).toEqual([
      { user_word_id: other },
    ])
    // The reading session is not personal word data and stays.
    expect(await sql('SELECT id FROM reading_session')).toHaveLength(1)
  })

  it('unknown ids are 404, bad ids 400', async () => {
    expect((await call('GET', '/api/words/12345')).statusCode).toBe(404)
    expect((await call('GET', '/api/words/abc')).statusCode).toBe(400)
    expect((await call('PATCH', '/api/words/12345', { lifecycle: 'suspended' })).statusCode).toBe(404)
    expect((await call('POST', '/api/words/12345/reset')).statusCode).toBe(404)
  })
})

describe('translations (BR-VOC-05)', () => {
  async function setup() {
    const word = (await addConsider()).body.word
    return { id: word.id as number, t: word.translations as { id: number; text: string }[] }
  }

  it('adds own translations; an active duplicate is 409, a deactivated one is re-activated', async () => {
    const { id, t } = await setup()
    const added = await call('POST', `/api/words/${id}/translations`, { text: 'думать' })
    expect(added.statusCode).toBe(200)
    expect(added.json().translations.at(-1)).toMatchObject({ text: 'думать', origin: 'user', ordinal: 5 })
    const dup = await call('POST', `/api/words/${id}/translations`, { text: 'рассматривать' })
    expect(dup.statusCode).toBe(409)
    await call('PATCH', `/api/words/${id}/translations/${t[0]!.id}`, { isActive: false })
    const back = await call('POST', `/api/words/${id}/translations`, { text: 'Рассматривать' })
    expect(back.json().translations[0]).toMatchObject({ id: t[0]!.id, isActive: true, origin: 'dictionary' })
  })

  it('deactivating every translation makes the word need translation', async () => {
    const { id, t } = await setup()
    let last
    for (const tr of t)
      last = await call('PATCH', `/api/words/${id}/translations/${tr.id}`, { isActive: false })
    expect(last!.json().lifecycle).toBe('needs_translation')
    expect(last!.json().translations.every((x: { isActive: boolean }) => !x.isActive)).toBe(true)
  })

  it('only own translations can be edited or deleted; text collisions are 409', async () => {
    const { id, t } = await setup()
    const mine = (await call('POST', `/api/words/${id}/translations`, { text: 'думать' }))
      .json()
      .translations.at(-1)
    expect((await call('PATCH', `/api/words/${id}/translations/${t[0]!.id}`, { text: 'x' })).statusCode).toBe(
      400,
    )
    expect((await call('DELETE', `/api/words/${id}/translations/${t[0]!.id}`)).statusCode).toBe(400)
    expect(
      (await call('PATCH', `/api/words/${id}/translations/${mine.id}`, { text: 'считать' })).statusCode,
    ).toBe(409)
    const edited = await call('PATCH', `/api/words/${id}/translations/${mine.id}`, { text: 'размышлять' })
    expect(edited.json().translations.at(-1)).toMatchObject({ id: mine.id, text: 'размышлять' })
    const deleted = await call('DELETE', `/api/words/${id}/translations/${mine.id}`)
    expect(deleted.json().translations).toHaveLength(5)
    expect((await call('PATCH', `/api/words/${id}/translations/99999`, { isActive: true })).statusCode).toBe(
      404,
    )
  })

  it('reorders in one transaction (swaps pass the deferred unique constraint); the full set is required', async () => {
    const { id, t } = await setup()
    const ids = t.map((x) => x.id)
    const reversed = [...ids].reverse()
    const res = await call('PUT', `/api/words/${id}/translations/order`, { ids: reversed })
    expect(res.statusCode).toBe(200)
    expect(res.json().translations.map((x: { id: number }) => x.id)).toEqual(reversed)
    expect(res.json().translations.map((x: { ordinal: number }) => x.ordinal)).toEqual([0, 1, 2, 3, 4])
    expect((await call('PUT', `/api/words/${id}/translations/order`, { ids: ids.slice(1) })).statusCode).toBe(
      400,
    )
    expect(
      (await call('PUT', `/api/words/${id}/translations/order`, { ids: [...ids.slice(1), ids[1]] }))
        .statusCode,
    ).toBe(400)
  })
})

describe('GET /api/words (list, search, filters)', () => {
  async function seed() {
    const consider = (await addConsider()).body.word.id
    const claim = (await add({ text: 'claim', dictionarySelection: { headword: 'claim' } })).body.word.id
    ctx.clock.set(new Date(NOW.getTime() + 60_000))
    const zorb = (await add({ text: 'zorbify' })).body.word.id
    ctx.clock.set(new Date(NOW.getTime() + 120_000))
    const well = (await add({ text: 'well-known', translations: [{ text: 'известный' }] })).body.word.id
    return { consider, claim, zorb, well }
  }
  const list = async (qs = '') => (await call('GET', `/api/words${qs}`)).json()
  const texts = (body: { items: { text: string }[] }) => body.items.map((i) => i.text)

  it('lists newest first with a preview of three active translations', async () => {
    await seed()
    const body = await list()
    expect(body.total).toBe(4)
    expect(texts(body)).toEqual(['well-known', 'zorbify', 'claim', 'consider'])
    expect(body.items[3]).toMatchObject({
      lifecycle: 'active',
      learning: 'new',
      translationsPreview: ['рассма́тривать', 'рассмотре́ть', 'обду́мывать'],
      nextDueAt: null,
      mistakes: 0,
    })
  })

  it('searches English text (compact too) and Russian translations without stress marks', async () => {
    await seed()
    expect(texts(await list('?search=CONS'))).toEqual(['consider'])
    expect(texts(await list('?search=wellknown'))).toEqual(['well-known'])
    expect(texts(await list('?search=well%20known'))).toEqual(['well-known'])
    expect(texts(await list(`?search=${encodeURIComponent('рассматр')}`))).toEqual(['consider'])
    expect(texts(await list(`?search=${encodeURIComponent('известн')}`))).toEqual(['well-known'])
    expect((await list('?search=nothing')).total).toBe(0)
  })

  it('filters by lifecycle and learning; sorts; pages', async () => {
    const { consider, zorb } = await seed()
    await call('PATCH', `/api/words/${zorb}`, { lifecycle: 'suspended' })
    await review(consider, 30, new Date('2026-12-11T10:00:00Z'), new Date('2027-01-10T10:00:00Z'))
    expect(texts(await list('?lifecycle=suspended'))).toEqual(['zorbify'])
    expect(texts(await list('?lifecycle=active&sort=alpha'))).toEqual(['claim', 'consider', 'well-known'])
    expect(texts(await list('?learning=well_learned'))).toEqual(['consider'])
    expect(texts(await list('?sort=due_asc'))[0]).toBe('consider')
    const page = await list('?sort=alpha&limit=2&offset=2')
    expect(page).toMatchObject({ total: 4 })
    expect(texts(page)).toEqual(['well-known', 'zorbify'])
    expect((await call('GET', '/api/words?limit=0')).statusCode).toBe(400)
    expect((await call('GET', '/api/words?sort=random')).statusCode).toBe(400)
  })

  it('filters words met in a PDF by fingerprint', async () => {
    await seed()
    const rs = await readingSession('fp-x')
    await add({
      text: 'claim',
      occurrence: {
        readingSessionId: rs,
        pageNumber: 2,
        selectedText: 'claims',
        contextSentence: 'He claims it.',
        selectionStart: 3,
        selectionEnd: 9,
      },
    })
    expect(texts(await list('?pdfFingerprint=fp-x'))).toEqual(['claim'])
    expect((await list('?pdfFingerprint=other')).total).toBe(0)
  })
})

describe('learning state (BR-STAT-02) and lookup (BR-DICT-04)', () => {
  it('well learned needs stability ≥ 21 days and R ≥ 0.80 on the ru_en card', async () => {
    const id = (await addConsider()).body.word.id
    await review(id, 30, new Date('2026-12-11T10:00:00Z'), new Date('2027-01-10T10:00:00Z'))
    const detail = (await call('GET', `/api/words/${id}`)).json()
    expect(detail.learning).toBe('well_learned')
    expect(detail.cards[0].retrievability).toBeGreaterThan(0.99)
    await review(id, 20, new Date('2026-12-11T10:00:00Z'), new Date('2026-12-31T10:00:00Z'))
    expect((await call('GET', `/api/words/${id}`)).json().learning).toBe('learning')
    // Long overdue: stability 30 but R(now) < 0.80.
    await review(id, 30, new Date('2026-01-01T10:00:00Z'), new Date('2026-02-01T10:00:00Z'))
    const overdue = (await call('GET', `/api/words/${id}`)).json()
    expect(overdue.learning).toBe('learning')
    expect(overdue.cards[0].retrievability).toBeLessThan(0.8)
  })

  it('lookup reports the saved word by compact key, also for inflected forms and custom words', async () => {
    const lookup = async (q: string) =>
      (await call('GET', `/api/dictionary/lookup?q=${encodeURIComponent(q)}`)).json().userWord
    expect(await lookup('consider')).toBeNull()
    const id = (await addConsider()).body.word.id
    await call('POST', `/api/words/${id}/translations`, { text: 'думать' })
    const t = (await call('GET', `/api/words/${id}`)).json().translations[1]
    await call('PATCH', `/api/words/${id}/translations/${t.id}`, { isActive: false })
    const expected = {
      id,
      text: 'consider',
      lifecycle: 'active',
      learning: 'new',
      translations: ['рассма́тривать', 'обду́мывать', 'счита́ть', 'полага́ть', 'думать'],
    }
    expect(await lookup('consider')).toEqual(expected)
    expect(await lookup('considered')).toEqual(expected)
    await add({ text: 'well known' })
    expect(await lookup('well-known')).toMatchObject({ text: 'well known', lifecycle: 'needs_translation' })
    await add({ text: 'zorbify', translations: [{ text: 'зорб' }] })
    expect(await lookup('zorbify')).toMatchObject({ text: 'zorbify', translations: ['зорб'] })
  })
})
