import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, HOST, resetDb, type TestContext } from './helpers.js'

// Phase 4: reading sessions (API_SPEC §4, BR-OCC-03/04) and POST /api/words/:id/occurrences (BR-OCC-01/02).
const NOW = new Date('2026-12-12T10:00:00.000Z')

let ctx: TestContext
beforeAll(async () => {
  ctx = await createTestApp()
})
afterAll(async () => {
  await ctx.app.close()
  await ctx.db.close()
})
beforeEach(async () => {
  await resetDb(ctx.db)
  ctx.clock.set(NOW)
})

const call = (method: 'GET' | 'POST', url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: HOST,
    ...(payload === undefined ? {} : { payload: payload as object }),
  })
const sql = async <T extends object>(text: string, params: unknown[] = []) =>
  (await ctx.db.pool.query<T>(text, params)).rows

const session = (fingerprint = 'fp-1', fileName = 'book.pdf', pageCount = 12) =>
  call('POST', '/api/reading-sessions', { pdfFingerprint: fingerprint, fileName, pageCount, fileSize: 2048 })

const occurrence = (readingSessionId: number, pageNumber = 3, contextSentence = 'We consider it.') => ({
  readingSessionId,
  pageNumber,
  selectedText: 'consider',
  contextSentence,
  selectionStart: 3,
  selectionEnd: 11,
})

async function addWord(text: string, readingSessionId?: number) {
  const res = await call('POST', '/api/words', {
    text,
    translations: [{ text: 'слово' }],
    ...(readingSessionId === undefined ? {} : { occurrence: occurrence(readingSessionId) }),
  })
  return res.json().word.id as number
}

describe('reading sessions', () => {
  it('creates a session with metadata only and opened_at from the clock', async () => {
    const res = await session('abc123', 'novel.pdf', 300)
    expect(res.statusCode).toBe(201)
    expect(res.json()).toEqual({
      id: 1,
      pdfFingerprint: 'abc123',
      fileName: 'novel.pdf',
      pageCount: 300,
      wordsInDocument: 0,
    })
    const rows = await sql('SELECT file_size, opened_at FROM reading_session')
    expect(rows).toEqual([{ file_size: '2048', opened_at: NOW }])
  })

  it('GET restores a session; wordsInDocument counts distinct words of any session with the same fingerprint', async () => {
    const first = (await session('fp-x')).json().id as number
    const w1 = await addWord('consider', first)
    await call('POST', `/api/words/${w1}/occurrences`, occurrence(first, 4))
    // The same PDF opened again later (new session, same fingerprint) still counts its words (BR-OCC-04).
    const second = (await session('fp-x')).json().id as number
    await addWord('claim', second)
    await addWord('unrelated')
    const other = (await session('fp-other')).json().id as number
    await addWord('march', other)

    const res = await call('GET', `/api/reading-sessions/${second}`)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ id: second, pdfFingerprint: 'fp-x', wordsInDocument: 2 })
  })

  it('validates the body and returns 404 for an unknown id', async () => {
    expect((await call('GET', '/api/reading-sessions/99')).statusCode).toBe(404)
    expect((await call('GET', '/api/reading-sessions/abc')).statusCode).toBe(400)
    const bad = [
      { pdfFingerprint: '', fileName: 'a.pdf', pageCount: 1, fileSize: 1 },
      { pdfFingerprint: 'x', fileName: 'a.pdf', pageCount: 0, fileSize: 1 },
      { pdfFingerprint: 'x', fileName: 'a.pdf', pageCount: 1, fileSize: -1 },
      { pdfFingerprint: 'x', fileName: 'a.pdf', pageCount: 1, fileSize: 1, data: 'file bytes' },
    ]
    for (const body of bad) expect((await call('POST', '/api/reading-sessions', body)).statusCode).toBe(400)
  })
})

describe('POST /api/words/:id/occurrences', () => {
  it('adds an occurrence once (201, then 200) and copies fingerprint and file name', async () => {
    const rs = (await session('fp-copy', 'copy.pdf')).json().id as number
    const id = await addWord('consider')
    const first = await call('POST', `/api/words/${id}/occurrences`, occurrence(rs))
    expect(first.statusCode).toBe(201)
    expect(first.json()).toMatchObject({
      occurrenceAdded: true,
      word: { id, occurrences: { total: 1, items: [{ fileName: 'copy.pdf', pageNumber: 3 }] } },
    })
    const again = await call('POST', `/api/words/${id}/occurrences`, occurrence(rs))
    expect(again.statusCode).toBe(200)
    expect(again.json()).toMatchObject({ occurrenceAdded: false, word: { occurrences: { total: 1 } } })
    // The same sentence opened in another session of the same PDF is still the same spot.
    const rs2 = (await session('fp-copy', 'renamed.pdf')).json().id as number
    const third = await call('POST', `/api/words/${id}/occurrences`, occurrence(rs2))
    expect(third.json().occurrenceAdded).toBe(false)
    // Sentence identity ignores case and spacing differences (normalized hash).
    const spaced = await call('POST', `/api/words/${id}/occurrences`, occurrence(rs, 3, 'We  CONSIDER it.'))
    expect(spaced.json().occurrenceAdded).toBe(false)
    expect(await sql('SELECT pdf_fingerprint, file_name FROM word_occurrence')).toEqual([
      { pdf_fingerprint: 'fp-copy', file_name: 'copy.pdf' },
    ])
  })

  it('404 for an unknown word or reading session; 400 for an invalid occurrence', async () => {
    const rs = (await session()).json().id as number
    expect((await call('POST', '/api/words/77/occurrences', occurrence(rs))).statusCode).toBe(404)
    const id = await addWord('consider')
    expect((await call('POST', `/api/words/${id}/occurrences`, occurrence(999))).statusCode).toBe(404)
    const outside = { ...occurrence(rs), selectionEnd: 40 }
    expect((await call('POST', `/api/words/${id}/occurrences`, outside)).statusCode).toBe(400)
    const zeroPage = { ...occurrence(rs), pageNumber: 0 }
    expect((await call('POST', `/api/words/${id}/occurrences`, zeroPage)).statusCode).toBe(400)
    // The session's PDF has 12 pages.
    const pastEnd = { ...occurrence(rs), pageNumber: 13 }
    expect((await call('POST', `/api/words/${id}/occurrences`, pastEnd)).statusCode).toBe(400)
    expect(
      (await call('POST', `/api/words/${id}/occurrences`, { ...occurrence(rs), pageNumber: 12 })).statusCode,
    ).toBe(201)
    await call('POST', '/api/words', { text: 'claim', occurrence: pastEnd }).then((r) =>
      expect(r.statusCode).toBe(400),
    )
    expect(await sql('SELECT page_number FROM word_occurrence')).toEqual([{ page_number: 12 }])
  })

  it('lists words of the current PDF via pdfFingerprint', async () => {
    const rs = (await session('fp-list')).json().id as number
    await addWord('consider', rs)
    await addWord('claim')
    const res = await call('GET', '/api/words?pdfFingerprint=fp-list')
    expect(res.json()).toMatchObject({ total: 1, items: [{ text: 'consider' }] })
  })
})
