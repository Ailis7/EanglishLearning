import { createReadStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { compactKey, normalizeKey } from '@el/core'
import { DICTIONARY_TABLES } from '@el/db'
import type pg from 'pg'
import { CopyWriter, copyArray, copyJson, copyRow, copyText } from './copy.js'
import { transformKaikkiEntry } from './kaikki-en.js'

// ARCHITECTURE §6: the whole dictionary is rebuilt in a separate schema and swapped in with renames, so lookups keep
// working during an import and a failed import leaves the current dictionary untouched.

const BUILD = 'dict_build'
const OLD = 'dict_old'
// Arbitrary constant key: only one import runs at a time.
const IMPORT_LOCK_KEY = 7_311_002

export interface SourceFile {
  /** Local path of the JSONL file (plain or gzip). */
  path: string
  version: string
  sourceUrl: string
}

export interface RebuildOptions {
  kaikkiEn: SourceFile
  log?: (message: string) => void
}

export interface RebuildStats {
  lines: number
  entries: number
  senses: number
  translations: number
  forms: number
  seconds: number
  /** Total size of the dictionary tables incl. indexes, bytes. */
  bytes: number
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
      const sourceId = 1
      await lockClient.query(
        `INSERT INTO ${BUILD}.dictionary_source (id, code, name, version, license, license_url, attribution, source_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          sourceId,
          KAIKKI_EN_SOURCE.code,
          KAIKKI_EN_SOURCE.name,
          opts.kaikkiEn.version,
          KAIKKI_EN_SOURCE.license,
          KAIKKI_EN_SOURCE.licenseUrl,
          KAIKKI_EN_SOURCE.attribution,
          opts.kaikkiEn.sourceUrl,
        ],
      )
      log(`Reading ${opts.kaikkiEn.path} …`)
      const counts = await loadKaikkiEnglish(pool, opts.kaikkiEn.path, sourceId, log)
      log('Building forms …')
      const forms = await finalizeForms(lockClient, sourceId)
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
        ...counts,
        forms,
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
  await client.query(
    `CREATE UNLOGGED TABLE ${BUILD}.form_raw (lang text, form_norm text, lemma_norm text, kind text, tags text[])`,
  )
}

async function openInput(path: string): Promise<NodeJS.ReadableStream> {
  const fh = await open(path, 'r')
  const magic = Buffer.alloc(2)
  await fh.read(magic, 0, 2, 0)
  await fh.close()
  const raw = createReadStream(path)
  return magic[0] === 0x1f && magic[1] === 0x8b ? raw.pipe(createGunzip()) : raw
}

async function loadKaikkiEnglish(
  pool: pg.Pool,
  path: string,
  sourceId: number,
  log: (m: string) => void,
): Promise<Omit<RebuildStats, 'forms' | 'seconds' | 'bytes'>> {
  const input = await openInput(path)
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
      `COPY ${BUILD}.form_raw (lang, form_norm, lemma_norm, kind, tags) FROM STDIN`,
    ),
  }
  const all = Object.values(writers)
  let lines = 0
  let entryId = 0
  let senseId = 0
  let translationId = 0
  const refCounter = new Map<string, number>()
  try {
    const rl = createInterface({ input, crlfDelay: Infinity })
    for await (const line of rl) {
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
          copyRow(['en', copyText(f.formNorm), copyText(f.lemmaNorm), f.kind, copyArray(f.tags)]),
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
  return { lines, entries: entryId, senses: senseId, translations: translationId }
}

/** Deduplicates form links (merging their tags) and drops spelling-variant links that point the wrong way. */
async function finalizeForms(client: pg.PoolClient, sourceId: number): Promise<number> {
  await client.query(
    `INSERT INTO ${BUILD}.dictionary_form (id, source_id, lang, form_norm, lemma_norm, kind, tags)
     SELECT row_number() OVER (ORDER BY lang, form_norm, kind, lemma_norm), $1, lang, form_norm, lemma_norm, kind,
            COALESCE(array_agg(DISTINCT tag ORDER BY tag) FILTER (WHERE tag IS NOT NULL), '{}')
       FROM ${BUILD}.form_raw LEFT JOIN LATERAL unnest(tags) AS tag ON true
      GROUP BY lang, form_norm, lemma_norm, kind`,
    [sourceId],
  )
  // Temporary helper indexes for counting translations per headword.
  await client.query(`CREATE INDEX tmp_entry_norm ON ${BUILD}.dictionary_entry (headword_norm)`)
  await client.query(`CREATE INDEX tmp_sense_entry ON ${BUILD}.dictionary_sense (entry_id)`)
  await client.query(`CREATE INDEX tmp_translation_sense ON ${BUILD}.dictionary_translation (sense_id)`)
  await client.query(`CREATE INDEX tmp_form_pair ON ${BUILD}.dictionary_form (form_norm, lemma_norm)`)
  for (const t of ['dictionary_entry', 'dictionary_sense', 'dictionary_translation', 'dictionary_form'])
    await client.query(`ANALYZE ${BUILD}.${t}`)
  // A spelling-variant link must point to the better-covered headword. Wiktionary lists alternatives in both
  // directions (color ↔ colour) and sometimes lists a common word as an alternative of a rare one (claim on "cleam").
  await client.query(
    `WITH cand AS (
       SELECT f.id, f.form_norm, f.lemma_norm FROM ${BUILD}.dictionary_form f
        WHERE f.kind = 'spelling_variant'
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
  // Links to a lemma that is not a headword lead nowhere (lemmas filtered out, broken targets).
  await client.query(
    `DELETE FROM ${BUILD}.dictionary_form f
      WHERE NOT EXISTS (SELECT 1 FROM ${BUILD}.dictionary_entry e WHERE e.headword_norm = f.lemma_norm)`,
  )
  for (const name of ['tmp_entry_norm', 'tmp_sense_entry', 'tmp_translation_sense', 'tmp_form_pair'])
    await client.query(`DROP INDEX ${BUILD}.${name}`)
  const { rows } = await client.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM ${BUILD}.dictionary_form`,
  )
  return Number(rows[0]?.n ?? 0)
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
