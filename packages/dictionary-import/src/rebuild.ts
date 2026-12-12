import { Readable } from 'node:stream'
import { createInterface } from 'node:readline'
import { compactKey, normalizeKey } from '@el/core'
import { DICTIONARY_TABLES } from '@el/db'
import type pg from 'pg'
import { openInput, tarMember, utf8 } from './archive.js'
import { CopyWriter, copyArray, copyJson, copyRow, copyText } from './copy.js'
import {
  parseTeiEntry,
  teiEdition,
  teiEntries,
  translationDedupKey,
  translationDedupKeys,
  type FreeDictEntry,
} from './freedict.js'
import {
  mergeFreeDictEntry,
  pickCandidates,
  type CandidateEntry,
  type CandidateSense,
} from './freedict-merge.js'
import { transformKaikkiEntry } from './kaikki-en.js'
import { LEXICON_EXCLUDED_TAGS, transformKaikkiRussianEntry } from './kaikki-ru.js'

// ARCHITECTURE §6: the whole dictionary is rebuilt in a separate schema and swapped in with renames, so lookups keep
// working during an import and a failed import leaves the current dictionary untouched.

const BUILD = 'dict_build'
const OLD = 'dict_old'
// Arbitrary constant key: only one import runs at a time.
const IMPORT_LOCK_KEY = 7_311_002

export interface SourceFile {
  /** Local path of the file (Kaikki: JSONL, plain or gzip; FreeDict: TEI, plain or `.tar.xz`). */
  path: string
  version: string
  sourceUrl: string
}

export interface RebuildOptions {
  kaikkiEn: SourceFile
  /** FreeDict eng-rus (WikDict) TEI; merged into the Kaikki senses. Optional. */
  freedict?: SourceFile
  /** Kaikki Russian JSONL: Russian forms, aspect pairs and the Russian lexicon. Optional (BR-EVAL-07 fallback). */
  kaikkiRu?: SourceFile
  log?: (message: string) => void
}

export interface FreeDictStats {
  entries: number
  /** FreeDict translations added to Kaikki senses (not already there). */
  addedTranslations: number
  /** Translation-only senses created in Kaikki entries for labels that match no sense. */
  newSenses: number
  /** Headwords (with part of speech) that Kaikki does not have. */
  newEntries: number
}

export interface RebuildStats {
  lines: number
  entries: number
  senses: number
  translations: number
  forms: number
  freedict: FreeDictStats | null
  /** Russian form links (inflections and aspect pairs). */
  ruForms: number
  lexicon: { en: number; ru: number }
  seconds: number
  /** Total size of the dictionary tables incl. indexes, bytes. */
  bytes: number
}

interface Counters {
  lines: number
  entryId: number
  senseId: number
  translationId: number
}

export const KAIKKI_EN_SOURCE = {
  code: 'kaikki-en',
  name: 'Kaikki.org English dictionary (Wiktextract, English Wiktionary)',
  license: 'CC BY-SA 4.0 (Wiktionary content; also GFDL)',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  attribution:
    'Wiktionary contributors (https://en.wiktionary.org). Extracted by Wiktextract: Tatu Ylonen, ' +
    '"Wiktextract: Wiktionary as Machine-Readable Structured Data", LREC 2022 (https://kaikki.org).',
} as const

export const FREEDICT_SOURCE = {
  code: 'freedict-eng-rus',
  name: 'FreeDict English-Russian (FreeDict+WikDict)',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  attribution:
    'Wiktionary contributors; WikDict by Karl Bartel (https://www.wikdict.com) via DBnary (Gilles Sérasset); ' +
    'distributed by the FreeDict project (https://freedict.org).',
} as const

export const KAIKKI_RU_SOURCE = {
  code: 'kaikki-ru',
  name: 'Kaikki.org Russian dictionary (Wiktextract, English Wiktionary): forms and aspect pairs only',
  license: 'CC BY-SA 4.0 (Wiktionary content; also GFDL)',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  attribution: KAIKKI_EN_SOURCE.attribution,
} as const

const SOURCE_IDS = { kaikkiEn: 1, freedict: 2, kaikkiRu: 3 } as const

export async function rebuildDictionary(pool: pg.Pool, opts: RebuildOptions): Promise<RebuildStats> {
  const log = opts.log ?? (() => undefined)
  const started = Date.now()
  const lockClient = await pool.connect()
  try {
    const { rows } = await lockClient.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [
      IMPORT_LOCK_KEY,
    ])
    if (!rows[0]?.ok) throw new Error('Another dictionary import is running.')
    try {
      await prepareBuildSchema(lockClient)
      const insertSource = async (
        id: number,
        meta: { code: string; name: string; license: string; licenseUrl: string; attribution: string },
        file: SourceFile,
      ) =>
        lockClient.query(
          `INSERT INTO ${BUILD}.dictionary_source (id, code, name, version, license, license_url, attribution, source_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            id,
            meta.code,
            meta.name,
            file.version,
            meta.license,
            meta.licenseUrl,
            meta.attribution,
            file.sourceUrl,
          ],
        )
      await insertSource(SOURCE_IDS.kaikkiEn, KAIKKI_EN_SOURCE, opts.kaikkiEn)
      log(`Reading ${opts.kaikkiEn.path} …`)
      const counters = await loadKaikkiEnglish(pool, opts.kaikkiEn.path, SOURCE_IDS.kaikkiEn, log)
      const kaikkiCounts = { ...counters }
      await createHelperIndexes(lockClient)

      let freedict: FreeDictStats | null = null
      if (opts.freedict) {
        await insertSource(SOURCE_IDS.freedict, FREEDICT_SOURCE, opts.freedict)
        log(`Merging FreeDict ${opts.freedict.path} …`)
        freedict = await mergeFreeDict(pool, lockClient, opts.freedict.path, counters, log)
      }
      if (opts.kaikkiRu) {
        await insertSource(SOURCE_IDS.kaikkiRu, KAIKKI_RU_SOURCE, opts.kaikkiRu)
        log(`Reading Russian forms from ${opts.kaikkiRu.path} …`)
        await loadKaikkiRussian(pool, opts.kaikkiRu.path, SOURCE_IDS.kaikkiRu, log)
      }
      log('Building forms …')
      const forms = await finalizeForms(lockClient)
      log('Building lexicons …')
      const lexicon = await buildLexicons(lockClient, opts.kaikkiRu !== undefined)
      await dropHelperIndexes(lockClient)
      log('Building indexes and constraints …')
      await copyIndexesAndConstraints(lockClient)
      for (const t of DICTIONARY_TABLES) await lockClient.query(`ANALYZE ${BUILD}.${t}`)
      log('Swapping in the new dictionary …')
      await swap(lockClient)
      const size = await lockClient.query<{ bytes: string }>(
        `SELECT sum(pg_total_relation_size(format('public.%I', t)::regclass))::text AS bytes
           FROM unnest($1::text[]) t`,
        [DICTIONARY_TABLES],
      )
      return {
        lines: kaikkiCounts.lines,
        entries: kaikkiCounts.entryId,
        senses: kaikkiCounts.senseId,
        translations: kaikkiCounts.translationId,
        forms: forms.en,
        freedict,
        ruForms: forms.ru,
        lexicon,
        seconds: Math.round((Date.now() - started) / 100) / 10,
        bytes: Number(size.rows[0]?.bytes ?? 0),
      }
    } finally {
      // Never wait forever on a lock held by a broken COPY session; a leftover schema is dropped on the next run.
      await lockClient.query(`SET lock_timeout = '30s'`).catch(() => undefined)
      await lockClient.query(`DROP SCHEMA IF EXISTS ${BUILD} CASCADE`).catch(() => undefined)
      await lockClient.query('RESET lock_timeout').catch(() => undefined)
      await lockClient.query('SELECT pg_advisory_unlock($1)', [IMPORT_LOCK_KEY]).catch(() => undefined)
    }
  } finally {
    lockClient.release()
  }
}

async function prepareBuildSchema(client: pg.PoolClient): Promise<void> {
  await client.query(`DROP SCHEMA IF EXISTS ${BUILD} CASCADE`)
  await client.query(`DROP SCHEMA IF EXISTS ${OLD} CASCADE`)
  await client.query(`CREATE SCHEMA ${BUILD}`)
  // Same columns, defaults and CHECK constraints as the migrated tables; keys and indexes come after loading.
  for (const t of DICTIONARY_TABLES) {
    await client.query(
      `CREATE TABLE ${BUILD}.${t} (LIKE public.${t} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING GENERATED)`,
    )
  }
  // Staging tables for form links (deduplicated later) and Kaikki Russian lemmas (for the lexicon and link checks).
  await client.query(
    `CREATE UNLOGGED TABLE ${BUILD}.form_raw (source_id smallint, lang text, form_norm text, lemma_norm text,
       kind text, tags text[])`,
  )
  await client.query(`CREATE UNLOGGED TABLE ${BUILD}.ru_lemma_raw (word_norm text)`)
}

const lineReader = async (path: string) =>
  createInterface({ input: Readable.from(await openInput(path)), crlfDelay: Infinity })

async function loadKaikkiEnglish(
  pool: pg.Pool,
  path: string,
  sourceId: number,
  log: (m: string) => void,
): Promise<Counters> {
  const writers = {
    entry: await CopyWriter.open(
      pool,
      `COPY ${BUILD}.dictionary_entry (id, source_id, headword, headword_norm, headword_compact, pos, ipa,
        word_count, tags, source_ref, sort_order) FROM STDIN`,
    ),
    sense: await CopyWriter.open(
      pool,
      `COPY ${BUILD}.dictionary_sense (id, entry_id, ordinal, gloss, tags, examples) FROM STDIN`,
    ),
    translation: await CopyWriter.open(
      pool,
      `COPY ${BUILD}.dictionary_translation (id, sense_id, lang, text, text_norm, sense_hint, source_id) FROM STDIN`,
    ),
    form: await CopyWriter.open(
      pool,
      `COPY ${BUILD}.form_raw (source_id, lang, form_norm, lemma_norm, kind, tags) FROM STDIN`,
    ),
  }
  const all = Object.values(writers)
  let lines = 0
  let entryId = 0
  let senseId = 0
  let translationId = 0
  const refCounter = new Map<string, number>()
  try {
    for await (const line of await lineReader(path)) {
      lines++
      if (lines % 100_000 === 0)
        log(`  ${lines.toLocaleString('en')} lines, ${entryId.toLocaleString('en')} entries`)
      if (line.trim() === '') continue
      let raw: unknown
      try {
        raw = JSON.parse(line)
      } catch {
        log(`  line ${lines}: invalid JSON, skipped`)
        continue
      }
      const { entry, forms } = transformKaikkiEntry(raw)
      for (const f of forms) {
        await writers.form.write(
          copyRow([sourceId, 'en', copyText(f.formNorm), copyText(f.lemmaNorm), f.kind, copyArray(f.tags)]),
        )
      }
      if (entry === null) continue
      entryId++
      const key = `${entry.headword}|${entry.pos}`
      const n = (refCounter.get(key) ?? 0) + 1
      refCounter.set(key, n)
      const headwordNorm = normalizeKey(entry.headword, 'en')
      await writers.entry.write(
        copyRow([
          entryId,
          sourceId,
          copyText(entry.headword),
          copyText(headwordNorm),
          copyText(compactKey(entry.headword)),
          copyText(entry.pos),
          copyArray(entry.ipa),
          Math.min(headwordNorm.split(' ').length, 32767),
          copyArray(entry.tags),
          copyText(`${key}|${n}`),
          lines,
        ]),
      )
      let ordinal = 0
      for (const s of entry.senses) {
        senseId++
        await writers.sense.write(
          copyRow([senseId, entryId, ordinal++, copyText(s.gloss), copyArray(s.tags), copyJson(s.examples)]),
        )
        for (const t of s.translations) {
          translationId++
          await writers.translation.write(
            copyRow([
              translationId,
              senseId,
              'ru',
              copyText(t.text),
              copyText(t.textNorm),
              copyText(t.hint),
              sourceId,
            ]),
          )
        }
      }
    }
    // Close every writer even if one fails, then report the first failure.
    const closed = await Promise.allSettled(all.map((w) => w.close()))
    const failed = closed.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed) throw failed.reason
  } catch (err) {
    for (const w of all) w.abort(err as Error)
    throw err
  }
  log(`  ${lines.toLocaleString('en')} lines read`)
  return { lines, entryId, senseId, translationId }
}

const HELPER_INDEXES = {
  tmp_entry_norm: 'dictionary_entry (headword_norm)',
  tmp_sense_entry: 'dictionary_sense (entry_id)',
  tmp_translation_sense: 'dictionary_translation (sense_id)',
} as const

/** Temporary indexes for the merge and form checks; the real ones are created after loading. */
async function createHelperIndexes(client: pg.PoolClient): Promise<void> {
  for (const [name, on] of Object.entries(HELPER_INDEXES))
    await client.query(`CREATE INDEX ${name} ON ${BUILD}.${on}`)
  for (const t of ['dictionary_entry', 'dictionary_sense', 'dictionary_translation'])
    await client.query(`ANALYZE ${BUILD}.${t}`)
}

async function dropHelperIndexes(client: pg.PoolClient): Promise<void> {
  for (const name of [...Object.keys(HELPER_INDEXES), 'tmp_form_pair'])
    await client.query(`DROP INDEX IF EXISTS ${BUILD}.${name}`)
}

const FREEDICT_BATCH = 500

/**
 * Streams the FreeDict TEI (plain or the published `.src.tar.xz`) and merges its translations into the loaded Kaikki
 * senses (DATABASE.md §2). Rows are appended with ids after Kaikki's, so Kaikki translations keep their order.
 */
async function mergeFreeDict(
  pool: pg.Pool,
  client: pg.PoolClient,
  path: string,
  counters: Counters,
  log: (m: string) => void,
): Promise<FreeDictStats> {
  const sourceId = SOURCE_IDS.freedict
  const stats: FreeDictStats = { entries: 0, addedTranslations: 0, newSenses: 0, newEntries: 0 }
  const writers = {
    entry: await CopyWriter.open(
      pool,
      `COPY ${BUILD}.dictionary_entry (id, source_id, headword, headword_norm, headword_compact, pos, ipa,
        word_count, tags, source_ref, sort_order) FROM STDIN`,
    ),
    sense: await CopyWriter.open(
      pool,
      `COPY ${BUILD}.dictionary_sense (id, entry_id, ordinal, gloss, tags, examples) FROM STDIN`,
    ),
    translation: await CopyWriter.open(
      pool,
      `COPY ${BUILD}.dictionary_translation (id, sense_id, lang, text, text_norm, sense_hint, source_id) FROM STDIN`,
    ),
  }
  const all = Object.values(writers)
  // Entries already seen by the merge (with senses it created), so later batches see its own additions.
  const known = new Map<string, CandidateEntry[]>()
  const nextOrdinal = new Map<number, number>()
  const refCounter = new Map<string, number>()
  let edition: string | null = null

  const writeTranslation = async (senseId: number, text: string, textNorm: string, hint: string | null) => {
    counters.translationId++
    stats.addedTranslations++
    await writers.translation.write(
      copyRow([
        counters.translationId,
        senseId,
        'ru',
        copyText(text),
        copyText(textNorm),
        copyText(hint),
        sourceId,
      ]),
    )
  }
  const writeSense = async (entryId: number, label: string, ts: { text: string; textNorm: string }[]) => {
    counters.senseId++
    const ordinal = nextOrdinal.get(entryId) ?? 0
    nextOrdinal.set(entryId, ordinal + 1)
    await writers.sense.write(
      copyRow([counters.senseId, entryId, ordinal, '\\N', copyArray([]), copyJson([])]),
    )
    for (const t of ts) await writeTranslation(counters.senseId, t.text, t.textNorm, label)
    const sense: CandidateSense = {
      id: counters.senseId,
      entryId,
      gloss: null,
      hints: new Set([label.toLowerCase()]),
      keys: new Set(ts.map((t) => translationDedupKey(t.text))),
    }
    return sense
  }

  const processBatch = async (batch: FreeDictEntry[]) => {
    const norms = [...new Set(batch.map((e) => e.headwordNorm))].filter((n) => !known.has(n))
    if (norms.length > 0) {
      const { rows } = await client.query<{
        entry_id: number
        headword_norm: string
        pos: string
        sense_id: number
        ordinal: number
        gloss: string | null
        hints: string[]
        texts: string[]
      }>(
        `SELECT e.id::float8 AS entry_id, e.headword_norm, e.pos, s.id::float8 AS sense_id, s.ordinal, s.gloss,
                COALESCE(array_agg(DISTINCT lower(t.sense_hint)) FILTER (WHERE t.sense_hint IS NOT NULL), '{}') AS hints,
                COALESCE(array_agg(t.text) FILTER (WHERE t.id IS NOT NULL), '{}') AS texts
           FROM ${BUILD}.dictionary_entry e
           JOIN ${BUILD}.dictionary_sense s ON s.entry_id = e.id
           LEFT JOIN ${BUILD}.dictionary_translation t ON t.sense_id = s.id
          WHERE e.headword_norm = ANY($1::text[])
          GROUP BY e.id, e.headword_norm, e.pos, e.sort_order, s.id, s.ordinal, s.gloss
          ORDER BY e.sort_order, s.ordinal`,
        [norms],
      )
      for (const n of norms) known.set(n, [])
      const byId = new Map<number, CandidateEntry>()
      for (const r of rows) {
        let entry = byId.get(r.entry_id)
        if (entry === undefined) {
          entry = { id: r.entry_id, pos: r.pos, senses: [] }
          byId.set(r.entry_id, entry)
          known.get(r.headword_norm)?.push(entry)
        }
        entry.senses.push({
          id: r.sense_id,
          entryId: r.entry_id,
          gloss: r.gloss,
          hints: new Set(r.hints),
          keys: new Set(r.texts.flatMap(translationDedupKeys)),
        })
        nextOrdinal.set(r.entry_id, Math.max(nextOrdinal.get(r.entry_id) ?? 0, r.ordinal + 1))
      }
    }
    for (const fd of batch) {
      const sameHeadword = known.get(fd.headwordNorm) ?? []
      const candidates = pickCandidates(fd, sameHeadword)
      for (const a of mergeFreeDictEntry(fd, candidates, sameHeadword)) {
        if (a.kind === 'add') await writeTranslation(a.senseId, a.text, a.textNorm, a.hint)
        else if (a.kind === 'new-sense') {
          const sense = await writeSense(a.entryId, a.label, a.translations)
          stats.newSenses++
          candidates.find((c) => c.id === a.entryId)?.senses.push(sense)
        } else {
          const e = a.entry
          const pos = e.pos ?? 'phrase'
          counters.entryId++
          stats.newEntries++
          const key = `${e.headword}|${pos}`
          const n = (refCounter.get(key) ?? 0) + 1
          refCounter.set(key, n)
          await writers.entry.write(
            copyRow([
              counters.entryId,
              sourceId,
              copyText(e.headword),
              copyText(e.headwordNorm),
              copyText(compactKey(e.headword)),
              copyText(pos),
              copyArray(e.ipa),
              Math.min(e.headwordNorm.split(' ').length, 32767),
              copyArray([]),
              copyText(`${key}|${n}`),
              // After every Kaikki entry: Kaikki's richer entries rank first for the same headword.
              counters.lines + stats.entries,
            ]),
          )
          const entry: CandidateEntry = { id: counters.entryId, pos, senses: [] }
          sameHeadword.push(entry)
          known.set(e.headwordNorm, sameHeadword)
          for (const s of e.senses) {
            counters.senseId++
            const ordinal = nextOrdinal.get(entry.id) ?? 0
            nextOrdinal.set(entry.id, ordinal + 1)
            await writers.sense.write(
              copyRow([counters.senseId, entry.id, ordinal, '\\N', copyArray([]), copyJson([])]),
            )
            for (const t of s.translations)
              await writeTranslation(counters.senseId, t.text, t.textNorm, s.label)
            entry.senses.push({
              id: counters.senseId,
              entryId: entry.id,
              gloss: null,
              hints: new Set(s.label === null ? [] : [s.label.toLowerCase()]),
              keys: new Set(s.translations.map((t) => translationDedupKey(t.text))),
            })
          }
        }
      }
    }
  }

  try {
    const text = utf8(tarMember(await openInput(path), (name) => name.endsWith('.tei')))
    async function* withHeader(): AsyncGenerator<string> {
      for await (const chunk of text) {
        if (edition === null) edition = teiEdition(chunk) ?? ''
        yield chunk
      }
    }
    let batch: FreeDictEntry[] = []
    for await (const xml of teiEntries(withHeader())) {
      const fd = parseTeiEntry(xml)
      if (fd === null) continue
      stats.entries++
      // A batch never splits one headword, so every entry of a headword sees the same candidates.
      if (batch.length >= FREEDICT_BATCH && batch[batch.length - 1]?.headwordNorm !== fd.headwordNorm) {
        await processBatch(batch)
        batch = []
      }
      batch.push(fd)
    }
    if (batch.length > 0) await processBatch(batch)
    const closed = await Promise.allSettled(all.map((w) => w.close()))
    const failed = closed.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed) throw failed.reason
  } catch (err) {
    for (const w of all) w.abort(err as Error)
    throw err
  }
  if (stats.entries === 0) throw new Error(`No FreeDict entries found in ${path}.`)
  if (edition)
    await client.query(`UPDATE ${BUILD}.dictionary_source SET version = $1 WHERE id = $2`, [
      edition,
      sourceId,
    ])
  log(
    `  ${stats.entries.toLocaleString('en')} FreeDict entries: ${stats.addedTranslations.toLocaleString('en')} ` +
      `translations added, ${stats.newSenses.toLocaleString('en')} new senses, ` +
      `${stats.newEntries.toLocaleString('en')} new headwords`,
  )
  return stats
}

/** Kaikki Russian: form → lemma links and aspect pairs (D7) plus the lemma list for the Russian lexicon. */
async function loadKaikkiRussian(
  pool: pg.Pool,
  path: string,
  sourceId: number,
  log: (m: string) => void,
): Promise<void> {
  const writers = {
    form: await CopyWriter.open(
      pool,
      `COPY ${BUILD}.form_raw (source_id, lang, form_norm, lemma_norm, kind, tags) FROM STDIN`,
    ),
    lemma: await CopyWriter.open(pool, `COPY ${BUILD}.ru_lemma_raw (word_norm) FROM STDIN`),
  }
  const all = Object.values(writers)
  let lines = 0
  let lemmas = 0
  try {
    for await (const line of await lineReader(path)) {
      lines++
      if (lines % 100_000 === 0) log(`  ${lines.toLocaleString('en')} lines`)
      if (line.trim() === '') continue
      let raw: unknown
      try {
        raw = JSON.parse(line)
      } catch {
        log(`  line ${lines}: invalid JSON, skipped`)
        continue
      }
      const out = transformKaikkiRussianEntry(raw)
      if (out.lemmaNorm === null) continue
      lemmas++
      await writers.lemma.write(copyRow([copyText(out.lemmaNorm)]))
      for (const f of out.forms)
        await writers.form.write(
          copyRow([sourceId, 'ru', copyText(f.formNorm), copyText(f.lemmaNorm), f.kind, copyArray(f.tags)]),
        )
    }
    const closed = await Promise.allSettled(all.map((w) => w.close()))
    const failed = closed.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed) throw failed.reason
  } catch (err) {
    for (const w of all) w.abort(err as Error)
    throw err
  }
  if (lemmas === 0) throw new Error(`No Russian entries found in ${path}.`)
  log(`  ${lines.toLocaleString('en')} lines read, ${lemmas.toLocaleString('en')} Russian entries`)
}

/** Deduplicates form links (merging their tags) and drops links that point nowhere or the wrong way. */
async function finalizeForms(client: pg.PoolClient): Promise<{ en: number; ru: number }> {
  await client.query(
    `INSERT INTO ${BUILD}.dictionary_form (id, source_id, lang, form_norm, lemma_norm, kind, tags)
     SELECT row_number() OVER (ORDER BY lang, form_norm, kind, lemma_norm, source_id), source_id, lang, form_norm,
            lemma_norm, kind,
            COALESCE(array_agg(DISTINCT tag ORDER BY tag) FILTER (WHERE tag IS NOT NULL), '{}')
       FROM ${BUILD}.form_raw LEFT JOIN LATERAL unnest(tags) AS tag ON true
      GROUP BY source_id, lang, form_norm, lemma_norm, kind`,
  )
  await client.query(`CREATE INDEX tmp_form_pair ON ${BUILD}.dictionary_form (form_norm, lemma_norm)`)
  await client.query(`CREATE INDEX tmp_ru_lemma ON ${BUILD}.ru_lemma_raw (word_norm)`)
  await client.query(`ANALYZE ${BUILD}.dictionary_form`)
  await client.query(`ANALYZE ${BUILD}.ru_lemma_raw`)
  // A spelling-variant link must point to the better-covered headword. Wiktionary lists alternatives in both
  // directions (color ↔ colour) and sometimes lists a common word as an alternative of a rare one (claim on "cleam").
  await client.query(
    `WITH cand AS (
       SELECT f.id, f.form_norm, f.lemma_norm FROM ${BUILD}.dictionary_form f
        WHERE f.lang = 'en' AND f.kind = 'spelling_variant'
          AND EXISTS (SELECT 1 FROM ${BUILD}.dictionary_entry e WHERE e.headword_norm = f.form_norm)
     ), words AS (
       SELECT w, (SELECT count(*) FROM ${BUILD}.dictionary_entry e
                    JOIN ${BUILD}.dictionary_sense s ON s.entry_id = e.id
                    JOIN ${BUILD}.dictionary_translation t ON t.sense_id = s.id
                   WHERE e.headword_norm = w) AS n
         FROM (SELECT form_norm AS w FROM cand UNION SELECT lemma_norm FROM cand) x
     )
     DELETE FROM ${BUILD}.dictionary_form d USING cand c, words wf, words wl
      WHERE d.id = c.id AND wf.w = c.form_norm AND wl.w = c.lemma_norm AND wl.n < wf.n`,
  )
  // Links to a lemma that is not a headword (English) or not a Russian entry lead nowhere.
  await client.query(
    `DELETE FROM ${BUILD}.dictionary_form f
      WHERE f.lang = 'en'
        AND NOT EXISTS (SELECT 1 FROM ${BUILD}.dictionary_entry e WHERE e.headword_norm = f.lemma_norm)`,
  )
  await client.query(
    `DELETE FROM ${BUILD}.dictionary_form f
      WHERE f.lang = 'ru' AND NOT EXISTS (SELECT 1 FROM ${BUILD}.ru_lemma_raw l WHERE l.word_norm = f.lemma_norm)`,
  )
  const { rows } = await client.query<{ lang: 'en' | 'ru'; n: string }>(
    `SELECT lang, count(*)::text AS n FROM ${BUILD}.dictionary_form GROUP BY lang`,
  )
  const count = (lang: string) => Number(rows.find((r) => r.lang === lang)?.n ?? 0)
  return { en: count('en'), ru: count('ru') }
}

// BR-EVAL-07 lexicon filter. Proper nouns are excluded by part of speech (`name`) and the `proper-noun` tag.
const EN_EXCLUDED_TAGS = [...LEXICON_EXCLUDED_TAGS, 'proper-noun']
const EN_WORD = `'^[a-z]+([''-][a-z]+)*$'`
const RU_WORD = `'^[а-яё]+(-[а-яё]+)*$'`

/**
 * Real-word lexicons (BR-EVAL-07), single words. EN: words of Kaikki headwords that have at least one sense without
 * an excluded tag, plus their inflections and spelling variants. RU (no exclusions): Kaikki Russian lemmas and forms plus every
 * word of the Russian translations; without Kaikki Russian no RU lexicon is built (the Russian typo threshold is 0).
 */
async function buildLexicons(
  client: pg.PoolClient,
  withRussian: boolean,
): Promise<{ en: number; ru: number }> {
  // A headword qualifies when one of its entries is not a proper noun and has a sense without an excluded tag.
  await client.query(
    `CREATE UNLOGGED TABLE ${BUILD}.en_headword_raw AS
     SELECT e.headword_norm AS w,
            bool_or(e.pos <> 'name' AND NOT (e.tags && $2::text[])
                    AND EXISTS (SELECT 1 FROM ${BUILD}.dictionary_sense s
                                 WHERE s.entry_id = e.id AND NOT (s.tags && $2::text[]))) AS ok
       FROM ${BUILD}.dictionary_entry e WHERE e.source_id = $1 AND e.headword_norm ~ ${EN_WORD}
      GROUP BY e.headword_norm`,
    [SOURCE_IDS.kaikkiEn, EN_EXCLUDED_TAGS],
  )
  await client.query(`CREATE INDEX tmp_en_headword ON ${BUILD}.en_headword_raw (w)`)
  // Single words only: a word of a multi-word expression is a word in its own right or not at all ("London plane").
  // Forms (inflections, spelling variants) count unless the form is a misspelling or a headword that does not qualify
  // (`teh`, `smth`); the lemma itself must qualify (no `cleams` from the obsolete `cleam`).
  await client.query(
    `INSERT INTO ${BUILD}.dictionary_lexicon (lang, word_norm)
     SELECT 'en', w FROM ${BUILD}.en_headword_raw WHERE ok
     UNION
     SELECT 'en', f.form_norm FROM ${BUILD}.dictionary_form f
      WHERE f.lang = 'en' AND f.kind IN ('inflection', 'spelling_variant') AND NOT (f.tags && $1::text[])
        AND f.form_norm ~ ${EN_WORD}
        AND NOT EXISTS (SELECT 1 FROM ${BUILD}.dictionary_form m
                         WHERE m.lang = 'en' AND m.kind = 'misspelling' AND m.form_norm = f.form_norm)
        AND NOT EXISTS (SELECT 1 FROM ${BUILD}.en_headword_raw h WHERE h.w = f.form_norm AND NOT h.ok)
        AND EXISTS (SELECT 1 FROM ${BUILD}.en_headword_raw h WHERE h.w = f.lemma_norm AND h.ok)`,
    [EN_EXCLUDED_TAGS],
  )
  if (withRussian) {
    await client.query(
      `INSERT INTO ${BUILD}.dictionary_lexicon (lang, word_norm)
       SELECT DISTINCT 'ru', w FROM (
         SELECT word_norm AS w FROM ${BUILD}.ru_lemma_raw
         UNION ALL
         SELECT form_norm FROM ${BUILD}.dictionary_form WHERE lang = 'ru' AND kind = 'inflection'
         UNION ALL
         SELECT unnest(regexp_split_to_array(text_norm, '[^а-яё-]+')) FROM ${BUILD}.dictionary_translation
       ) x WHERE w ~ ${RU_WORD}`,
    )
  }
  const { rows } = await client.query<{ lang: string; n: string }>(
    `SELECT lang, count(*)::text AS n FROM ${BUILD}.dictionary_lexicon GROUP BY lang`,
  )
  const count = (lang: string) => Number(rows.find((r) => r.lang === lang)?.n ?? 0)
  return { en: count('en'), ru: count('ru') }
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

/** Recreates the migrated tables' keys, indexes and foreign keys (same names) on the build tables. */
async function copyIndexesAndConstraints(client: pg.PoolClient): Promise<void> {
  await client.query(`SET maintenance_work_mem = '512MB'`)
  // With only pg_catalog on the search path, definitions name tables schema-qualified (public.…).
  await client.query('SET search_path = pg_catalog')
  try {
    const { rows: constraints } = await client.query<{
      tbl: string
      name: string
      type: string
      def: string
    }>(
      `SELECT c.conrelid::regclass::text AS tbl, c.conname AS name, c.contype AS type,
              pg_get_constraintdef(c.oid) AS def
         FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND c.contype IN ('p', 'u', 'f')
          AND c.conrelid::regclass::text = ANY($1::text[])
        ORDER BY c.contype = 'f', c.conname`,
      [DICTIONARY_TABLES.map((t) => `public.${t}`)],
    )
    const { rows: indexes } = await client.query<{ name: string; def: string }>(
      `SELECT i.indexname AS name, i.indexdef AS def FROM pg_indexes i
        WHERE i.schemaname = 'public' AND i.tablename = ANY($1::text[])
          AND NOT EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_class ic ON ic.oid = c.conindid
                           WHERE ic.relname = i.indexname AND c.contype IN ('p', 'u'))`,
      [DICTIONARY_TABLES],
    )
    // Only table references move to the build schema (operator classes such as public.gin_trgm_ops stay).
    const toBuild = (s: string) => s.replace(/(^|\bON |\bREFERENCES )public\./g, `$1${BUILD}.`)
    for (const c of constraints.filter((x) => x.type !== 'f'))
      await client.query(`ALTER TABLE ${toBuild(c.tbl)} ADD CONSTRAINT ${quoteIdent(c.name)} ${c.def}`)
    for (const i of indexes) await client.query(toBuild(i.def))
    for (const c of constraints.filter((x) => x.type === 'f'))
      await client.query(
        `ALTER TABLE ${toBuild(c.tbl)} ADD CONSTRAINT ${quoteIdent(c.name)} ${toBuild(c.def)}`,
      )
  } finally {
    await client.query('RESET search_path')
  }
}

async function swap(client: pg.PoolClient): Promise<void> {
  await client.query('BEGIN')
  try {
    await client.query(`SET LOCAL lock_timeout = '30s'`)
    await client.query(`CREATE SCHEMA ${OLD}`)
    for (const t of DICTIONARY_TABLES) await client.query(`ALTER TABLE public.${t} SET SCHEMA ${OLD}`)
    for (const t of DICTIONARY_TABLES) await client.query(`ALTER TABLE ${BUILD}.${t} SET SCHEMA public`)
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  }
  await client.query(`DROP SCHEMA ${OLD} CASCADE`)
}
