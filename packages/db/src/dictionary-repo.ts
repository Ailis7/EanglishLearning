import type pg from 'pg'

// Dictionary read queries (DATABASE.md §2). Plain SQL: the lookup needs array parameters, trigram operators and
// json aggregation that are clearer in SQL than in the query builder.

export interface Queryable {
  query: pg.Pool['query']
}

export interface DictionarySourceRow {
  code: string
  name: string
  version: string
  license: string
  licenseUrl: string
  attribution: string
  sourceUrl: string
  importedAt: Date
}

export interface EntryRow {
  id: number
  headword: string
  headwordNorm: string
  pos: string
  ipa: string[]
  tags: string[]
  sortOrder: number
}

export interface FormRow {
  formNorm: string
  lemmaNorm: string
  kind: 'inflection' | 'spelling_variant' | 'misspelling' | 'aspect_pair'
  tags: string[]
}

export interface SenseRow {
  id: number
  entryId: number
  ordinal: number
  gloss: string | null
  tags: string[]
  examples: { text: string; translation?: string }[]
  translations: { text: string; source: string; hint: string | null }[]
}

export async function isDictionaryImported(db: Queryable): Promise<boolean> {
  const res = await db.query<{ imported: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM dictionary_source) AS imported',
  )
  return res.rows[0]?.imported ?? false
}

export async function listDictionarySources(db: Queryable): Promise<DictionarySourceRow[]> {
  const res = await db.query<DictionarySourceRow>(
    `SELECT code, name, version, license, license_url AS "licenseUrl", attribution, source_url AS "sourceUrl",
            imported_at AS "importedAt"
       FROM dictionary_source ORDER BY id`,
  )
  return res.rows
}

const ENTRY_COLUMNS = `id::float8 AS id, headword, headword_norm AS "headwordNorm", pos, ipa, tags,
  sort_order AS "sortOrder"`

/** Entries whose normalized or compact headword equals one of the keys (BR-DICT-03 step 1). */
export async function findEntriesByKeys(
  db: Queryable,
  norms: string[],
  compacts: string[],
): Promise<EntryRow[]> {
  const res = await db.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM dictionary_entry
      WHERE headword_norm = ANY($1::text[]) OR headword_compact = ANY($2::text[])
      ORDER BY sort_order`,
    [norms, compacts],
  )
  return res.rows
}

/** Entries whose normalized headword is one of `norms` (lemmas, phrase candidates). */
export async function findEntriesByNorms(db: Queryable, norms: string[]): Promise<EntryRow[]> {
  if (norms.length === 0) return []
  const res = await db.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM dictionary_entry WHERE headword_norm = ANY($1::text[]) ORDER BY sort_order`,
    [norms],
  )
  return res.rows
}

/** Form → lemma links for the given forms, in a stable order (inflections first). */
export async function findForms(db: Queryable, lang: 'en' | 'ru', forms: string[]): Promise<FormRow[]> {
  if (forms.length === 0) return []
  const res = await db.query<FormRow>(
    `SELECT form_norm AS "formNorm", lemma_norm AS "lemmaNorm", kind, tags FROM dictionary_form
      WHERE lang = $1 AND form_norm = ANY($2::text[])
      ORDER BY array_position(ARRAY['inflection','spelling_variant','misspelling','aspect_pair'], kind), id`,
    [lang, forms],
  )
  return res.rows
}

/** Senses of the entries with their Russian translations, in source order. */
export async function loadSenses(db: Queryable, entryIds: number[]): Promise<SenseRow[]> {
  if (entryIds.length === 0) return []
  const res = await db.query<SenseRow>(
    `SELECT s.id::float8 AS id, s.entry_id::float8 AS "entryId", s.ordinal, s.gloss, s.tags, s.examples,
            COALESCE(json_agg(json_build_object('text', t.text, 'source', src.code, 'hint', t.sense_hint)
                     ORDER BY t.id) FILTER (WHERE t.id IS NOT NULL), '[]'::json) AS translations
       FROM dictionary_sense s
       LEFT JOIN dictionary_translation t ON t.sense_id = s.id
       LEFT JOIN dictionary_source src ON src.id = t.source_id
      WHERE s.entry_id = ANY($1::bigint[])
      GROUP BY s.id
      ORDER BY s.entry_id, s.ordinal`,
    [entryIds],
  )
  return res.rows
}

/** BR-DICT-03 step 4: trigram suggestions for a word that was not found. */
export async function findSimilarHeadwords(
  db: Queryable,
  norm: string,
  limit = 5,
): Promise<{ headword: string; similarity: number }[]> {
  const res = await db.query<{ headword: string; similarity: number }>(
    `SELECT headword, similarity FROM (
       SELECT DISTINCT ON (headword_norm) headword, similarity(headword_norm, $1)::float8 AS similarity, sort_order
         FROM dictionary_entry WHERE headword_norm % $1
        ORDER BY headword_norm, sort_order
     ) x ORDER BY similarity DESC, sort_order LIMIT $2`,
    [norm, limit],
  )
  return res.rows.map((r) => ({ headword: r.headword, similarity: Math.round(r.similarity * 100) / 100 }))
}

/** Autocomplete: headwords starting with the prefix, shortest first, with their parts of speech. */
export async function suggestHeadwords(
  db: Queryable,
  prefixNorm: string,
  limit: number,
): Promise<{ headword: string; pos: string[] }[]> {
  const pattern = `${prefixNorm.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const res = await db.query<{ headword: string; pos: string[] }>(
    `SELECT headword, array_agg(DISTINCT pos ORDER BY pos) AS pos FROM (
       SELECT headword, headword_norm, pos, sort_order FROM dictionary_entry
        WHERE headword_norm LIKE $1
        ORDER BY char_length(headword_norm), sort_order
        LIMIT 500
     ) x GROUP BY headword
     ORDER BY min(char_length(headword_norm)), min(sort_order) LIMIT $2`,
    [pattern, limit],
  )
  return res.rows
}
