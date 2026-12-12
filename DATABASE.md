# Database design (PostgreSQL 18)

Status: **Accepted** (2026-12-11). Implemented with a Drizzle ORM schema and generated SQL migrations in `packages/db`.
Extension (first, hand-written migration): `pg_trgm`.

Two logically separate areas:
- **Dictionary** (`dictionary_*`): imported, read-only, rebuilt by the importer. No foreign keys from personal data.
- **Personal** (everything else): vocabulary, learning state, history, settings.

Conventions:
- Personal tables: `integer generated always as identity` PKs (single user, far below 2³¹; maps to JS numbers).
  Dictionary tables: plain `bigint` keys (Drizzle `mode: 'number'`, `smallint` for `dictionary_source`) **assigned by
  the importer** while streaming, so child rows can reference parents without a round-trip (no identity).
- All times `timestamptz NOT NULL DEFAULT now()` unless stated nullable.
- Enumerations as `text NOT NULL CHECK (… IN …)`; booleans `NOT NULL`.
- `*_norm` / `*_compact` columns hold `normalizeKey()` / `compactKey()` output computed in application code (BR-NORM),
  so no SQL normalization functions are needed.
- All columns are `NOT NULL` unless listed as nullable.

## 1. ER diagram

```mermaid
erDiagram
  dictionary_source ||--o{ dictionary_entry : provides
  dictionary_entry ||--o{ dictionary_sense : has
  dictionary_sense ||--o{ dictionary_translation : has
  dictionary_source ||--o{ dictionary_form : provides
  dictionary_source ||--o{ dictionary_lexicon : provides

  user_word ||--o{ practice_translation : has
  user_word ||--o{ word_occurrence : "met in"
  reading_session ||--o{ word_occurrence : contains
  user_word ||--|{ card : "ru_en + en_ru"
  card ||--o{ review_log : "FSRS history"
  study_session ||--o{ study_session_item : contains
  card ||--o{ study_session_item : "selected as"
  study_session_item ||--o{ attempt : "answered by"
  attempt |o--o| review_log : "caused"
```

## 2. Dictionary tables (rebuilt as a whole by `dict:import`)

### dictionary_source
`id smallint PK`, `code text UNIQUE` (`kaikki-en`, `freedict-eng-rus`, `kaikki-ru`), `name`, `version`,
`license`, `license_url`, `attribution`, `source_url` (text), `imported_at`.

### dictionary_entry
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| source_id | smallint FK → dictionary_source ON DELETE CASCADE | |
| headword | text | original (case kept, e.g. `March`, `give up`) |
| headword_norm | text | `normalizeKey` |
| headword_compact | text | `compactKey` |
| pos | text | `verb`, `noun`, `adj`, `adv`, `phrase`, `prep_phrase`, `idiom`, `name`, … |
| ipa | text[] | may be empty |
| word_count | smallint | |
| tags | text[] | entry-level tags (e.g. `proper-noun`) |
| source_ref | text | stable id in the source |
| sort_order | int | source order |

Indexes: `(headword_norm text_pattern_ops)` (equality and prefix search for autocomplete), `(headword_compact)`,
GIN `(headword_norm gin_trgm_ops)`, `UNIQUE (source_id, source_ref)`.
Kaikki `source_ref` = `headword|pos|n` (n = occurrence of that headword and POS in the file; Kaikki has no ids).

### dictionary_sense
`id bigint PK`, `entry_id FK → dictionary_entry ON DELETE CASCADE`, `ordinal smallint`, `gloss text NULL`
(null for translation-only senses), `tags text[]`, `examples jsonb` (`[{text, translation?}]`, ≤ 3).
Index `(entry_id, ordinal)`.

### dictionary_translation
`id bigint PK`, `sense_id FK → dictionary_sense ON DELETE CASCADE`, `lang text CHECK (lang = 'ru')`, `text`
(original, with stress marks), `text_norm`, `sense_hint text NULL` (the translation table's sense label, e.g.
"think about seriously"; Kaikki attaches translations to labels, not to senses: the importer matches each label to the
definition sharing at least half of its content words, otherwise it creates a translation-only sense with `gloss NULL`), `source_id FK → dictionary_source ON DELETE CASCADE`.
Indexes: `(sense_id)`, `(text_norm)` (reverse lookup for `alternative`), `(source_id)`.

FreeDict translations are merged into the Kaikki sense with the same (headword_norm, pos) and the same sense label
(else the best-matching definition, else a new translation-only sense), skipping translations Kaikki already has for
the headword in any part of speech (compared by `normalizeKey` with parenthesised parts removed). FreeDict headwords
that Kaikki does not have at all get their own entry with translation-only senses, `source_id = freedict`, sorted after
all Kaikki entries; a headword Kaikki has only under another part of speech is skipped (WikDict's part of speech is
then usually wrong, e.g. `distant` as a noun). TEI parts of speech are mapped to Kaikki's (`n` → noun, `v` → verb, `pn` → name,
`phraseologicalUnit` → phrase; a phrase or an entry without POS merges into any entry with the headword). Because the importer
always rebuilds all sources in a fixed order (ARCHITECTURE §6), cross-source links cannot go stale.

### dictionary_form
Form → lemma links: English inflections and spelling variants (Kaikki English `forms`, `form_of`, `alt_of`),
misspellings (`misspelling` tag → correct form), Russian inflections and verb aspect partners (Kaikki Russian).
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| source_id | smallint FK ON DELETE CASCADE | |
| lang | text CHECK in (`en`,`ru`) | |
| form_norm | text | `considered`, `colour`, `рассмотреть` |
| lemma_norm | text | `consider`, `color`, `рассматривать` |
| kind | text CHECK in (`inflection`,`spelling_variant`,`misspelling`,`aspect_pair`) | |
| tags | text[] | e.g. `past`, `plural`, `comparative`, `participle` (used by BR-EVAL-03 allow-list) |

Indexes: `UNIQUE (lang, form_norm, lemma_norm, kind, source_id)`, `(lang, lemma_norm)`, `(source_id)`.

### dictionary_lexicon (Phase 2b)
Real-word guard lexicons (BR-EVAL-07): `lang text CHECK in ('en','ru')`, `word_norm text`; `PRIMARY KEY (lang, word_norm)`.
Built by the importer; single words only (BR-EVAL-07 is applied per word). `en`: single-word Kaikki English headwords
with at least one entry that is not a proper noun and has a sense without an excluded tag (misspelling, obsolete,
archaic, dialectal, rare, abbreviation, proper-noun), plus their inflections and spelling variants unless the form is a
misspelling or a headword that does not qualify (the lemma must qualify too: no `cleams` from the obsolete `cleam`).
`ru` (no tag exclusions, as BR-EVAL-07 says): all Kaikki Russian lemmas (modern spelling), their inflections, and every word of every Russian translation. Without Kaikki Russian the `ru` lexicon is empty.

## 3. Personal tables

### user_word
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| text | text | canonical display form (BR-VOC-03); `CHECK (char_length(text) BETWEEN 1 AND 80)` |
| text_norm | text | |
| text_compact | text **UNIQUE** | duplicate prevention (BR-VOC-01) |
| word_count | smallint | `CHECK (word_count BETWEEN 1 AND 8)` |
| status | text CHECK in (`active`,`suspended`) default `active` | "needs translation" is derived |
| created_at, updated_at | timestamptz | |

Index: GIN `(text_norm gin_trgm_ops)`.

### practice_translation
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| user_word_id | FK → user_word ON DELETE CASCADE | |
| text | text | `CHECK (char_length(text) BETWEEN 1 AND 120)` |
| text_norm | text | |
| pos | text NULL | |
| sense_gloss | text NULL | |
| origin | text CHECK in (`dictionary`,`user`) | |
| is_active | boolean default true | |
| ordinal | smallint | |
| created_at | timestamptz | |

Constraints: `UNIQUE (user_word_id, text_norm)`; `UNIQUE (user_word_id, ordinal) DEFERRABLE INITIALLY DEFERRED`.
Index: GIN `(text_norm gin_trgm_ops)` (search by Russian).

### reading_session
`id integer PK`, `pdf_fingerprint text`, `file_name text`, `page_count int CHECK (page_count ≥ 1)`,
`file_size bigint`, `opened_at`. Constraint `UNIQUE (id, pdf_fingerprint)` (target of the composite FK below).
Index `(pdf_fingerprint)`.

### word_occurrence
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| user_word_id | FK → user_word ON DELETE CASCADE | |
| reading_session_id | integer NULL | composite FK below |
| pdf_fingerprint | text | copied from reading_session by the server |
| file_name | text | copied |
| page_number | int `CHECK (page_number ≥ 1)` | |
| selected_text | text | original form |
| context_sentence | text `CHECK (char_length(context_sentence) ≤ 300)` | |
| context_hash | uuid | `md5(normalized sentence)::uuid` |
| selection_start, selection_end | int | UTF-16 code units (BR-NORM-08); `CHECK (0 ≤ selection_start AND selection_start < selection_end)`; the upper bound (≤ sentence length) is checked by the API, because `char_length` counts code points |
| created_at | timestamptz | |

Constraints: `UNIQUE (user_word_id, pdf_fingerprint, page_number, context_hash)` (BR-OCC-02);
`FOREIGN KEY (reading_session_id, pdf_fingerprint) REFERENCES reading_session (id, pdf_fingerprint) ON DELETE SET NULL (reading_session_id)`.
Index `(pdf_fingerprint, user_word_id)`.

### card
Columns mirror the ts-fsrs 6 FSRS-6 `Card` (verified against 6.0.1; re-verified in Phase 5).
| Column | Type | Notes |
|---|---|---|
| id | integer PK | also the ts-fsrs `cardId` (fuzz seed) |
| user_word_id | FK → user_word ON DELETE CASCADE | |
| direction | text CHECK in (`ru_en`,`en_ru`) | |
| fsrs_model | text CHECK in (`FSRS-6`) | |
| state | smallint CHECK (state BETWEEN 0 AND 3) | 0 New, 2 Review (1/3 unused with empty steps) |
| schedule_status | text CHECK in (`new`,`learning`,`review`) | required by ts-fsrs 6 |
| due_at | timestamptz | |
| stability | double precision CHECK (≥ 0) | 0 when New |
| difficulty | double precision CHECK (BETWEEN 0 AND 10) | 0 when New, else 1–10 |
| scheduled_days | double precision CHECK (≥ 0) | |
| learning_step | int CHECK (≥ 0) | |
| reps, lapses | int CHECK (≥ 0) | |
| last_review_at | timestamptz NULL | `CHECK ((state = 0) = (last_review_at IS NULL))` |
| updated_at | timestamptz | |

Constraints: `UNIQUE (user_word_id, direction)`; `UNIQUE (id, user_word_id)` (composite FK target).
Two cards per word are created in one transaction (BR-VOC-09), verified by a repository test.

### review_log
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| card_id | FK → card ON DELETE CASCADE | |
| attempt_id | integer NULL UNIQUE, FK → attempt ON DELETE NO ACTION | the main-round attempt; null for resets. The FK is added with the `attempt` table (Phase 5) |
| rating | smallint CHECK in (0,1,2,3) | 0 = Manual (reset), 1 Again, 2 Hard, 3 Good |
| review_time | timestamptz | |
| pre_state, pre_schedule_status, pre_due_at, pre_stability, pre_difficulty, pre_scheduled_days, pre_learning_step, pre_reps, pre_lapses | same types as `card` | pre-review snapshot |
| pre_last_review_at | timestamptz NULL | |
| rolled_back | boolean default false | set by "Accept my answer" (BR-EVAL-10) |

Constraint: `CHECK ((rating = 0) = (attempt_id IS NULL))`. Index `(card_id, review_time, id)`.
`NO ACTION` is checked at statement end, so a word-delete cascade that removes both rows succeeds, while stray deletes
of attempts are blocked. Sessions and attempts are never deleted except through word deletion.

### study_session
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| mode | text CHECK in (`all`,`current_pdf`) | |
| direction | text CHECK in (`ru_en`,`en_ru`,`mixed`) | |
| requested_size | smallint CHECK in (10,20,30,50) | |
| pdf_fingerprint | text NULL | `CHECK ((mode = 'current_pdf') = (pdf_fingerprint IS NOT NULL))` |
| pdf_file_name | text NULL | for display |
| status | text CHECK in (`active`,`completed`,`abandoned`) | |
| started_at | timestamptz | |
| ended_at | timestamptz NULL | `CHECK ((status = 'active') = (ended_at IS NULL))` |
| summary | jsonb NULL | frozen counts at end (BR-SES-11); `CHECK ((status = 'active') = (summary IS NULL))` |

Partial unique index: `CREATE UNIQUE INDEX one_active_session ON study_session ((true)) WHERE status = 'active'`
(BR-SES-09). A concurrent second insert raises `23505`, mapped to `409 CONFLICT`.
Phase and current item are **derived** (no stored pointer): current = the lowest-`position` `pending` item, else the
lowest-`retry_seq` queued item; phase = `main` if any pending item, else `retry` if any queued item, else finished.

### study_session_item
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| session_id | FK → study_session ON DELETE CASCADE | |
| card_id | integer | composite FK below |
| user_word_id | integer | composite FK below (uniqueness rule) |
| position | smallint | main-round order |
| bucket | text CHECK in (`new`,`due`,`other`) | |
| from_current_pdf | boolean | |
| frozen | jsonb | prompt, hint target, accepted variants (BR-PROMPT-03) |
| hint_used_main | boolean default false | BR-HINT-02 |
| status | text CHECK in (`pending`,`passed`,`failed_pending_retry`,`passed_on_retry`,`failed_final`,`skipped`) | |
| retry_seq | int NULL | position in retry queue; `CHECK ((retry_seq IS NOT NULL) = (status = 'failed_pending_retry'))` |
| retry_failures | smallint default 0 | for the retry cap (BR-SES-06) |

Constraints: `FOREIGN KEY (card_id, user_word_id) REFERENCES card (id, user_word_id) ON DELETE CASCADE`;
`UNIQUE (session_id, card_id)`, `UNIQUE (session_id, user_word_id)` (BR-SEL-06), `UNIQUE (session_id, position)`,
`UNIQUE (session_id, retry_seq)` (each item at most once in the queue, by construction), `UNIQUE (id, session_id)`.
Index `(card_id)`.
Re-appending to the queue: `retry_seq = max(retry_seq) + 1` within the session, under the session row lock.

### attempt
| Column | Type | Notes |
|---|---|---|
| id | integer PK | |
| client_attempt_id | uuid | idempotency key (BR-SES-10) |
| payload_hash | text | detects reuse of a key with a different payload |
| session_id | integer | composite FK below |
| session_item_id | integer | composite FK below |
| round | text CHECK in (`main`,`main_reask`,`retry`) | `main_reask` = second answer after `alternative` |
| input_method | text CHECK in (`voice`,`text`,`none`) | `none` = "I don't know" |
| recognized_text | text NULL | |
| recognized_alternatives | jsonb NULL | `[{transcript, confidence}]` |
| recognition_count | smallint NULL CHECK (≥ 1) | |
| confirmed_answer | text NULL CHECK (char_length ≤ 200) | null for `dont_know` |
| hint_used | boolean | |
| outcome | text CHECK in (`correct`,`correct_form`,`alternative`,`typo`,`incorrect`,`dont_know`) | |
| overridden | boolean default false | "Accept my answer" |
| matched_answer | text NULL | |
| edit_distance | smallint NULL | `CHECK ((outcome = 'typo') = (edit_distance IS NOT NULL))` |
| fsrs_rating | smallint NULL CHECK in (1,2,3) | set on the attempt that triggered the review |
| created_at | timestamptz | |

Constraints: `UNIQUE (client_attempt_id)`; `FOREIGN KEY (session_item_id, session_id) REFERENCES study_session_item (id, session_id) ON DELETE CASCADE`;
`CHECK ((outcome = 'dont_know') = (input_method = 'none'))`;
`CHECK (round <> 'retry' OR fsrs_rating IS NULL)`;
`CREATE UNIQUE INDEX one_main_attempt_per_item ON attempt (session_item_id) WHERE round = 'main'`.
Indexes: `(session_item_id)`, `(session_id, created_at)`,
`(created_at DESC) WHERE outcome IN ('incorrect','dont_know') AND NOT overridden` (problem words join via item).
Card, word and direction are reached through the item (no denormalized copies).

### app_settings
Single row: `id smallint PK CHECK (id = 1)`, `settings jsonb` (read as `{...defaults, ...stored}` then validated, so new
fields never break old rows), `updated_at`.

## 4. Key queries

- **Add word**: `INSERT … ON CONFLICT (text_compact) DO NOTHING RETURNING id`; if nothing returned, select the existing word.
- **Lookup**: entries by `headword_norm = $q OR headword_compact = $c`, plus entries for lemmas from
  `dictionary_form WHERE lang = 'en' AND form_norm = $q`.
- **Answer facts** (one round-trip): for the answer's tokens, `dictionary_form` rows, `dictionary_lexicon` membership,
  and (for `ru_en`) `dictionary_translation.text_norm = ANY(prompted)` joined to entry headwords.
- **Selection candidates**: all cards of practisable words with `EXISTS` on `word_occurrence.pdf_fingerprint` for the PDF
  flag; R and ordering are computed in core (a personal vocabulary is at most a few thousand cards).
- **Vocabulary list**: loaded in full with per-word aggregates (mistakes, cards) and filtered/sorted in the service using
  core functions; paginated by offset.

## 5. Integrity rules

- Deleting a `user_word` cascades to translations, occurrences, cards, review logs, items and attempts (BR-VOC-07).
  Completed sessions keep their frozen `summary`. If the word is in the active session, its item is removed by the
  cascade and the derived current item simply moves on.
- Suspend / reset / last translation deactivated for a word in the active session → its item becomes `skipped`
  (BR-VOC-12), in the same transaction, under the session row lock.
- Attempt + FSRS card update + review-log insert + item status change happen in one transaction with
  `SELECT … FOR UPDATE` on the session row. Word-mutating endpoints take the same lock when an active session exists.
- Dictionary rebuild never touches personal tables (tested).

## 6. Migrations

- `drizzle-kit generate` from `packages/db/src/schema.ts`; SQL committed under `packages/db/migrations`.
- Custom SQL migrations (`pg_trgm`, partial unique indexes, deferrable constraints, composite FKs with column lists)
  via `drizzle-kit generate --custom`.
- The server applies pending migrations on start under a Postgres advisory lock and refuses to start on failure.
  Tests migrate a fresh tmpfs database once per run.
