import { createDb, type DbHandle } from '@el/db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CopyWriter, copyArray, copyJson, copyText } from '../src/copy.js'

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5433/english_learning_test'

let db: DbHandle
beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL)
  await db.pool.query('CREATE TABLE IF NOT EXISTS copy_probe (n integer, t text, a text[], j jsonb)')
})
afterAll(async () => {
  await db.pool.query('DROP TABLE IF EXISTS copy_probe')
  await db.close()
})

describe('COPY writer', () => {
  it('round-trips escaped text, arrays and JSON (NUL dropped, lone surrogates replaced)', async () => {
    await db.pool.query('TRUNCATE copy_probe')
    const w = await CopyWriter.open(db.pool, 'COPY copy_probe (n, t, a, j) FROM STDIN')
    const text = 'tab\there\\back\nline\u0000x'
    await w.write(
      `1\t${copyText(text)}\t${copyArray(['a "q"', 'b\\c', 'x,y'])}\t${copyJson({ s: 'n\u0000ul \uD800' })}\n`,
    )
    await w.write(`2\t${copyText(null)}\t${copyArray([])}\t${copyJson([])}\n`)
    await w.close()
    const { rows } = await db.pool.query('SELECT n, t, a, j FROM copy_probe ORDER BY n')
    expect(rows).toEqual([
      { n: 1, t: 'tab\there\\back\nlinex', a: ['a "q"', 'b\\c', 'x,y'], j: { s: 'nul �' } },
      { n: 2, t: null, a: [], j: [] },
    ])
  })

  it('a failing COPY rejects on close; abort afterwards is harmless and the pool keeps working', async () => {
    const w = await CopyWriter.open(db.pool, 'COPY copy_probe (n) FROM STDIN')
    await w.write('not a number\n')
    await expect(w.close()).rejects.toThrow()
    expect(() => w.abort(new Error('x'))).not.toThrow()
    const { rows } = await db.pool.query('SELECT 1 AS ok')
    expect(rows).toEqual([{ ok: 1 }])
  })

  it('abort during a COPY releases the connection without unhandled errors', async () => {
    const w = await CopyWriter.open(db.pool, 'COPY copy_probe (n) FROM STDIN')
    await w.write('1\n')
    w.abort(new Error('stop'))
    expect(() => w.abort(new Error('again'))).not.toThrow()
    const { rows } = await db.pool.query('SELECT 1 AS ok')
    expect(rows).toEqual([{ ok: 1 }])
  })
})
