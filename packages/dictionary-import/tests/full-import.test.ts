import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDb, type DbHandle } from '@el/db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rebuildDictionary, type RebuildStats } from '../src/rebuild.js'

// Phase 2b: Kaikki English → FreeDict merge → Kaikki Russian forms → lexicons, on fixtures.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5433/english_learning_test'
const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url))
const file = (name: string, version = 'fixture') => ({
  path: fixture(name),
  version,
  sourceUrl: `https://example.test/${name}`,
})

let db: DbHandle
let stats: RebuildStats
beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL)
  stats = await rebuildDictionary(db.pool, {
    kaikkiEn: file('kaikki-en-sample.jsonl'),
    freedict: file('freedict-sample.src.tar.xz', 'from cli'),
    kaikkiRu: file('kaikki-ru-sample.jsonl'),
  })
})
afterAll(async () => {
  await db.close()
})

const q = async <T extends object>(sql: string, params: unknown[] = []) =>
  (await db.pool.query<T>(sql, params)).rows

const translations = (headword: string, pos: string) =>
  q<{ gloss: string | null; text: string; source: string; sense_hint: string | null }>(
    `SELECT s.gloss, t.text, src.code AS source, t.sense_hint FROM dictionary_translation t
       JOIN dictionary_sense s ON s.id = t.sense_id JOIN dictionary_entry e ON e.id = s.entry_id
       JOIN dictionary_source src ON src.id = t.source_id
      WHERE e.headword = $1 AND e.pos = $2 ORDER BY s.ordinal, t.id`,
    [headword, pos],
  )

describe('full dictionary import (ARCHITECTURE §6)', () => {
  it('records all three sources; the FreeDict version comes from the TEI edition', async () => {
    expect(await q('SELECT id, code, version FROM dictionary_source ORDER BY id')).toEqual([
      { id: 1, code: 'kaikki-en', version: 'fixture' },
      { id: 2, code: 'freedict-eng-rus', version: '2026.12.07' },
      { id: 3, code: 'kaikki-ru', version: 'fixture' },
    ])
    expect(stats.freedict).toEqual({ entries: 8, addedTranslations: 6, newSenses: 1, newEntries: 2 })
  })

  it('merges FreeDict translations into the Kaikki sense with the same label, without duplicates', async () => {
    expect(await translations('claim', 'noun')).toEqual([
      {
        gloss: 'A demand of ownership.',
        text: 'прете́нзия',
        source: 'kaikki-en',
        sense_hint: 'demand of ownership',
      },
      // New in FreeDict; прете́нзия is already there.
      {
        gloss: 'A demand of ownership.',
        text: 'притяза́ние',
        source: 'freedict-eng-rus',
        sense_hint: 'demand of ownership',
      },
      // утвержде́ние is part of the Kaikki cell "утвержде́ние, заявле́ние", so it is not added again.
      {
        gloss: 'A statement believed to be true.',
        text: 'утвержде́ние, заявле́ние',
        source: 'kaikki-en',
        sense_hint: 'statement',
      },
      // "legal right to land" matches no definition: a translation-only sense; прете́нзия is already there.
      { gloss: null, text: 'пра́во', source: 'freedict-eng-rus', sense_hint: 'legal right to land' },
    ])
    // претендова́ть (на) = претендова́ть (на); заявля́ть о права́х is new.
    expect((await translations('claim', 'verb')).map((t) => [t.text, t.source])).toEqual([
      ['претендова́ть (на)', 'kaikki-en'],
      ['сдать', 'kaikki-en'],
      ['заявля́ть о права́х', 'freedict-eng-rus'],
    ])
  })

  it('dedups across parts of speech and phrases without POS', async () => {
    // FreeDict color (v): Kaikki has color only as a noun, so no second entry with a doubtful part of speech.
    expect(await translations('color', 'verb')).toEqual([])
    // The one-gloss noun takes every label (as in Kaikki), so колори́т joins it.
    expect((await translations('color', 'noun')).map((t) => t.text)).toEqual(['цвет', 'колори́т'])
    expect((await translations('look forward to', 'verb')).map((t) => t.source)).toEqual(['kaikki-en'])
  })

  it('adds nothing that Kaikki already has for the headword', async () => {
    const consider = await translations('consider', 'verb')
    expect(consider.filter((t) => t.source === 'freedict-eng-rus')).toEqual([])
  })

  it('adds FreeDict headwords that Kaikki lacks after the Kaikki entries', async () => {
    const rows = await q<{ headword: string; pos: string; ipa: string[]; source_ref: string }>(
      `SELECT headword, pos, ipa, source_ref FROM dictionary_entry WHERE source_id = 2 ORDER BY sort_order`,
    )
    expect(rows).toEqual([
      { headword: 'rock & roll', pos: 'noun', ipa: ['/ˌɹɒk ən ˈɹəʊl/'], source_ref: 'rock & roll|noun|1' },
      { headword: 'Moscow', pos: 'name', ipa: [], source_ref: 'Moscow|name|1' },
    ])
  })

  it('stores Russian inflections and aspect pairs (D7)', async () => {
    const rows = await q<{ form_norm: string; lemma_norm: string; kind: string; source_id: number }>(
      `SELECT form_norm, lemma_norm, kind, source_id FROM dictionary_form WHERE lang = 'ru'
        ORDER BY lemma_norm, kind, form_norm`,
    )
    expect(rows).toEqual([
      { form_norm: 'окрестности', lemma_norm: 'окрестность', kind: 'inflection', source_id: 3 },
      { form_norm: 'окрестностях', lemma_norm: 'окрестность', kind: 'inflection', source_id: 3 },
      { form_norm: 'рассмотреть', lemma_norm: 'рассматривать', kind: 'aspect_pair', source_id: 3 },
      { form_norm: 'рассматривал', lemma_norm: 'рассматривать', kind: 'inflection', source_id: 3 },
      { form_norm: 'рассматриваю', lemma_norm: 'рассматривать', kind: 'inflection', source_id: 3 },
      { form_norm: 'рассматривающий', lemma_norm: 'рассматривать', kind: 'inflection', source_id: 3 },
      { form_norm: 'рассматривать', lemma_norm: 'рассмотреть', kind: 'aspect_pair', source_id: 3 },
      { form_norm: 'рассмотрел', lemma_norm: 'рассмотреть', kind: 'inflection', source_id: 3 },
      { form_norm: 'рассмотрю', lemma_norm: 'рассмотреть', kind: 'inflection', source_id: 3 },
    ])
    expect(stats.ruForms).toBe(9)
  })

  it('builds filtered lexicons (BR-EVAL-07)', async () => {
    const words = async (lang: string) =>
      (
        await q<{ word_norm: string }>('SELECT word_norm FROM dictionary_lexicon WHERE lang = $1', [lang])
      ).map((r) => r.word_norm)
    const en = await words('en')
    for (const w of [
      'consider',
      'considered',
      'considers',
      'claim',
      'claims',
      'colour',
      'color',
      'surrounding',
    ])
      expect(en).toContain(w)
    // Misspellings, archaic-only words, proper nouns, abbreviations, FreeDict-only headwords, multi-word expressions.
    for (const w of ['recieve', 'teh', 'yclept', 'ycleptest', 'moscow', 'e.g', 'give up', 'up', 'rock'])
      expect(en).not.toContain(w)
    const ru = await words('ru')
    for (const w of [
      'рассматривать',
      'рассмотреть',
      'рассмотрел',
      'окрестностях',
      'живот',
      'вельми',
      'палка',
      'палочка',
    ])
      expect(ru).toContain(w)
    // Translation words count too (multi-word translations are split).
    for (const w of ['претензия', 'ждать', 'нетерпением', 'рок-н-ролл']) expect(ru).toContain(w)
    for (const w of ['котъ', 'окрестностѣ']) expect(ru).not.toContain(w)
    expect(stats.lexicon).toEqual({ en: en.length, ru: ru.length })
  })

  it('leaves no staging tables or helper indexes behind', async () => {
    expect(await q(`SELECT nspname FROM pg_namespace WHERE nspname LIKE 'dict_%'`)).toEqual([])
    expect(await q(`SELECT indexname FROM pg_indexes WHERE indexname LIKE 'tmp_%'`)).toEqual([])
  })

  it('a broken FreeDict archive fails the import and keeps the current dictionary', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'el-fd-'))
    const broken = join(dir, 'broken.src.tar.xz')
    const bytes = await readFile(fixture('freedict-sample.src.tar.xz'))
    await writeFile(broken, bytes.subarray(0, Math.floor(bytes.length / 2)))
    try {
      await expect(
        rebuildDictionary(db.pool, {
          kaikkiEn: file('kaikki-en-sample.jsonl', 'second'),
          freedict: { path: broken, version: 'x', sourceUrl: 'https://example.test/broken' },
          kaikkiRu: file('kaikki-ru-sample.jsonl'),
        }),
      ).rejects.toThrow()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
    expect(await q(`SELECT version FROM dictionary_source WHERE code = 'kaikki-en'`)).toEqual([
      { version: 'fixture' },
    ])
    expect(await q(`SELECT nspname FROM pg_namespace WHERE nspname LIKE 'dict_%'`)).toEqual([])
    // The advisory lock was released: another import can run.
    const again = await rebuildDictionary(db.pool, { kaikkiEn: file('kaikki-en-sample.jsonl') })
    expect(again.entries).toBe(stats.entries)
  })
})
