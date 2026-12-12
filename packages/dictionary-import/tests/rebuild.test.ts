import { fileURLToPath } from 'node:url'
import { createDb, type DbHandle, writeSettings } from '@el/db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rebuildDictionary } from '../src/rebuild.js'

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://el:el@127.0.0.1:5433/english_learning_test'
const FIXTURE = fileURLToPath(new URL('../fixtures/kaikki-en-sample.jsonl', import.meta.url))
const source = { path: FIXTURE, version: 'fixture', sourceUrl: 'https://example.test/kaikki' }

let db: DbHandle
beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL)
})
afterAll(async () => {
  await db.close()
})

const q = async <T extends object>(sql: string, params: unknown[] = []) =>
  (await db.pool.query<T>(sql, params)).rows

describe('Kaikki English import (ARCHITECTURE §6)', () => {
  it('imports entries, senses, translations and form links from a fixture', async () => {
    const stats = await rebuildDictionary(db.pool, { kaikkiEn: source })
    expect(stats).toMatchObject({ lines: 36, entries: 27, freedict: null, ruForms: 0 })
    expect(stats.lexicon.ru).toBe(0)
    expect(stats.bytes).toBeGreaterThan(0)

    const [src] = await q<{ code: string; version: string }>('SELECT code, version FROM dictionary_source')
    expect(src).toEqual({ code: 'kaikki-en', version: 'fixture' })

    // Filtered out: form-of-only entries, misspellings, suffixes, other languages, no gloss, invalid JSON.
    const headwords = (await q<{ headword: string }>('SELECT DISTINCT headword FROM dictionary_entry')).map(
      (r) => r.headword,
    )
    for (const missing of ['recieve', '-ness', 'Haus', 'nogloss']) expect(headwords).not.toContain(missing)
    expect(headwords).toContain('e.g.')
    expect(
      await q('SELECT pos FROM dictionary_entry WHERE headword = $1 ORDER BY sort_order', ['considered']),
    ).toEqual([{ pos: 'adj' }])
  })

  it('stores senses with examples (≤ 3, examples before quotations) and IPA', async () => {
    const [entry] = await q<{ ipa: string[]; id: string }>(
      `SELECT id, ipa FROM dictionary_entry WHERE headword = 'consider'`,
    )
    expect(entry?.ipa).toEqual(['/kənˈsɪdə/'])
    const senses = await q<{ gloss: string; examples: { text: string }[] }>(
      'SELECT gloss, examples FROM dictionary_sense WHERE entry_id = $1 ORDER BY ordinal',
      [entry?.id],
    )
    expect(senses.map((s) => s.gloss)).toEqual([
      'To think about seriously.',
      'To think about whether one will do something.',
      'To assign some quality to.',
      null,
    ])
    expect(senses[0]?.examples.map((e) => e.text)).toEqual([
      'Consider the offer carefully.',
      'Second example.',
      'Third example.',
    ])
  })

  it('attaches translations to the matching sense; unmatched labels become translation-only senses', async () => {
    const rows = await q<{ gloss: string | null; text: string; text_norm: string; sense_hint: string }>(
      `SELECT s.gloss, t.text, t.text_norm, t.sense_hint FROM dictionary_translation t
         JOIN dictionary_sense s ON s.id = t.sense_id JOIN dictionary_entry e ON e.id = s.entry_id
        WHERE e.headword = 'consider' ORDER BY t.id`,
    )
    expect(rows).toEqual([
      {
        gloss: 'To think about seriously.',
        text: 'рассма́тривать',
        text_norm: 'рассматривать',
        sense_hint: 'think about seriously',
      },
      {
        gloss: 'To think about seriously.',
        text: 'рассмотре́ть',
        text_norm: 'рассмотреть',
        sense_hint: 'think about seriously',
      },
      {
        gloss: 'To think about whether one will do something.',
        text: 'обду́мывать',
        text_norm: 'обдумывать',
        sense_hint: 'think of doing',
      },
      {
        gloss: 'To assign some quality to.',
        text: 'счита́ть',
        text_norm: 'считать',
        sense_hint: 'assign some quality to',
      },
      { gloss: null, text: 'полага́ть', text_norm: 'полагать', sense_hint: 'hold an opinion' },
    ])
  })

  it('re-attaches sense-level translations by label; unmatched labels become translation-only senses', async () => {
    const rows = await q<{ gloss: string | null; text: string; sense_hint: string }>(
      `SELECT s.gloss, t.text, t.sense_hint FROM dictionary_translation t JOIN dictionary_sense s ON s.id = t.sense_id
         JOIN dictionary_entry e ON e.id = s.entry_id WHERE e.headword = 'weigh' ORDER BY t.id`,
    )
    // Phase 2b (owner review): Wiktextract put ве́сить on "To measure the weight of." but its label matches no
    // definition, so it is shown as its own sense with the label instead of on a possibly wrong definition.
    expect(rows).toEqual([
      { gloss: 'To consider carefully.', text: 'обду́мывать', sense_hint: 'consider carefully' },
      { gloss: null, text: 'ве́сить', sense_hint: 'qqq unrelated' },
    ])
  })

  it('cleans Latin qualifiers from translations and keeps parentheses', async () => {
    const rows = await q<{ text: string }>(
      `SELECT t.text FROM dictionary_translation t JOIN dictionary_sense s ON s.id = t.sense_id
         JOIN dictionary_entry e ON e.id = s.entry_id WHERE e.headword = 'claim' AND e.pos = 'verb' ORDER BY t.id`,
    )
    expect(rows.map((r) => r.text)).toEqual(['претендова́ть (на)', 'сдать'])
  })

  it('stores form links: inflections, form-of, misspellings and one-way spelling variants', async () => {
    const forms = await q<{ form_norm: string; lemma_norm: string; kind: string; tags: string[] }>(
      `SELECT form_norm, lemma_norm, kind, tags FROM dictionary_form
        WHERE form_norm IN ('considered', 'claims', 'claim', 'teh', 'gray', 'recieve', 'colour', 'color', 'surroundings', 'usage notes',
                            'more considered')
        ORDER BY form_norm, lemma_norm, kind`,
    )
    expect(forms).toEqual([
      {
        form_norm: 'claims',
        lemma_norm: 'claim',
        kind: 'inflection',
        tags: ['plural', 'present', 'singular', 'third-person'],
      },
      // teh → the / "for humorous" and gray → gray out were dropped (lemma not a headword, or longer than the form).
      // claim → cleem (a rare word listing claim as its alternative) and color → colour were dropped: a variant link
      // must point to the headword with more translations.: colour has fewer translations than color.
      { form_norm: 'colour', lemma_norm: 'color', kind: 'spelling_variant', tags: ['Commonwealth'] },
      { form_norm: 'considered', lemma_norm: 'consider', kind: 'inflection', tags: ['participle', 'past'] },
      { form_norm: 'recieve', lemma_norm: 'receive', kind: 'misspelling', tags: [] },
      { form_norm: 'surroundings', lemma_norm: 'surrounding', kind: 'inflection', tags: ['plural'] },
    ])
  })

  it('rebuilding replaces the dictionary and never touches personal tables', async () => {
    await writeSettings(db.db, { theme: 'dark' })
    const before = await q<{ n: string }>('SELECT count(*)::text AS n FROM dictionary_entry')
    await rebuildDictionary(db.pool, { kaikkiEn: { ...source, version: 'second' } })
    const after = await q<{ n: string }>('SELECT count(*)::text AS n FROM dictionary_entry')
    expect(after).toEqual(before)
    expect(await q('SELECT version FROM dictionary_source')).toEqual([{ version: 'second' }])
    expect(await q('SELECT settings FROM app_settings')).toEqual([{ settings: { theme: 'dark' } }])
    // Keys, indexes and foreign keys keep their migrated names after the swap; no build schema is left.
    const idx = await q<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'dictionary_entry' ORDER BY 1`,
    )
    expect(idx.map((r) => r.indexname)).toEqual([
      'dictionary_entry_headword_compact_idx',
      'dictionary_entry_headword_norm_idx',
      'dictionary_entry_headword_trgm_idx',
      'dictionary_entry_pkey',
      'dictionary_entry_source_ref_uq',
    ])
    const fks = await q(
      `SELECT conname FROM pg_constraint WHERE conrelid = 'public.dictionary_sense'::regclass AND contype = 'f'`,
    )
    expect(fks).toEqual([{ conname: 'dictionary_sense_entry_id_dictionary_entry_id_fk' }])
    expect(await q(`SELECT nspname FROM pg_namespace WHERE nspname LIKE 'dict_%'`)).toEqual([])
    await db.pool.query('TRUNCATE app_settings')
  })

  it('a failed import leaves the current dictionary in place', async () => {
    await expect(
      rebuildDictionary(db.pool, { kaikkiEn: { ...source, path: '/nonexistent/file.jsonl' } }),
    ).rejects.toThrow()
    expect(await q('SELECT version FROM dictionary_source')).toEqual([{ version: 'second' }])
  })
})
