# Database design (PostgreSQL 18)

Status: **Proposed**. Implemented with Drizzle ORM schema + generated SQL migrations in `packages/db`.
Extensions (first, hand-written migration): `pg_trgm`, `unaccent`.

Two logically separate areas:
- **Dictionary** (`dictionary_*`): imported, read-only, replaceable per source. No foreign keys from personal data.
- **Personal** (everything else): the user's vocabulary, learning state and history.

Conventions: `bigint generated always as identity` primary keys (`uuid` for client-visible session ids is not
needed: a single user); `timestamptz` for all times; `text` + `CHECK` instead of Postgres enums (easier
migrations); `*_norm` columns hold `normalizeKey()` output computed in application code (BR-NORM-01), so no
`unaccent` in index expressions is required.

## 1. ER diagram

```mermaid
erDiagram
  dictionary_source ||--o{ dictionary_entry : provides
  dictionary_entry ||--o{ dictionary_sense : has
  dictionary_sense ||--o{ dictionary_translation : has
  dictionary_source ||--o{ dictionary_form : provides

  user_word ||--o{ practice_translation : has
  user_word ||--o{ word_occurrence : "met in"
  reading_session ||--o{ word_occurrence : contains
  user_word ||--|{ card : "ru_en + en_ru"
  card ||--o{ review_log : "FSRS history"
  study_session ||--o{ study_session_item : contains
  card ||--o{ study_session_item : "selected as"
  study_session_item ||--o{ attempt : "answered by"
  attempt |o--o| review_log : "scheduled by"
```

## 2. Dictionary tables

### dictionary_source
| Column | Type | Notes |
|---|---|---|
| id | smallint PK | |
| code | text UNIQUE | `kaikki-en`, `freedict-eng-rus`, `kaikki-ru-forms` |
| name, version, license, license_url, attribution, source_url | text | shown on About page (BR-DICT-06) |
| imported_at | timestamptz | |
| entry_count | int | |

### dictionary_entry
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| source_id | smallint FK → dictionary_source ON DELETE CASCADE | |
| headword | text | original, e.g. `give up` |
| headword_norm | text | `normalizeKey(headword)` |
| pos | text | normalized part of speech (`verb`, `noun`, `adj`, `adv`, `phrase`, `prep_phrase`, `idiom`, …) |
| ipa | text[] | may be empty |
| word_count | smallint | number of tokens (multi-word ≥ 2) |
| source_ref | text | stable id in the source (e.g. Kaikki word+pos+etymology index) |
| sort_order | int | source order (for stable display) |

Indexes: `(headword_norm)` btree; GIN `headword_norm gin_trgm_ops` (suggestions); `UNIQUE (source_id, source_ref)`.

### dictionary_sense
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| entry_id | bigint FK → dictionary_entry ON DELETE CASCADE | |
| ordinal | smallint | order within the entry |
| gloss | text | English definition (may be null for translation-only senses) |
| tags | text[] | e.g. `transitive`, `figuratively` |
| examples | jsonb | `[{text, translation?}]`, max 3 kept |

Index: `(entry_id, ordinal)`.

### dictionary_translation
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| sense_id | bigint FK → dictionary_sense ON DELETE CASCADE | translations not tied to a sense go to a synthetic sense with null gloss |
| lang | char(2) | `ru` |
| text | text | original incl. stress marks |
| text_norm | text | normalized |
| sense_hint | text | the source's short sense label (e.g. "think about seriously") |
| source_id | smallint FK | origin (Kaikki or FreeDict) |

Indexes: `(sense_id)`; `(text_norm)` btree (reverse lookup for the `alternative` outcome, BR-EVAL-03).

### dictionary_form
Form → lemma mapping for English (from Kaikki `forms` and `form_of`) and Russian (Kaikki Russian forms).
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| source_id | smallint FK ON DELETE CASCADE | |
| lang | char(2) | `en`, `ru` |
| form_norm | text | e.g. `considered` |
| lemma_norm | text | e.g. `consider` |
| tags | text[] | e.g. `past`, `plural` |

Indexes: `UNIQUE (lang, form_norm, lemma_norm, source_id)`; `(lang, lemma_norm)`.

## 3. Personal tables

### user_word
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| text | text NOT NULL | canonical display form (BR-VOC-03) |
| text_norm | text NOT NULL **UNIQUE** | duplicate prevention (BR-VOC-01) |
| word_count | smallint NOT NULL | |
| status | text NOT NULL default `active` CHECK in (`active`,`suspended`) | `needs translation` is derived (no active translation) |
| note | text | optional user note |
| created_at, updated_at | timestamptz NOT NULL | |

Indexes: GIN `text_norm gin_trgm_ops` (search); `(status, created_at)`.

### practice_translation
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| user_word_id | bigint FK → user_word ON DELETE CASCADE | |
| text | text NOT NULL | Russian, original |
| text_norm | text NOT NULL | |
| pos | text | from dictionary, nullable |
| sense_gloss | text | for display |
| origin | text CHECK in (`dictionary`,`user`) | |
| is_active | boolean NOT NULL default true | BR-VOC-05 |
| ordinal | smallint NOT NULL | display/prompt order |
| created_at | timestamptz | |

Constraints: `UNIQUE (user_word_id, text_norm)`. Index: GIN `text_norm gin_trgm_ops` (search by Russian).

### reading_session
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| pdf_fingerprint | text NOT NULL | PDF.js `fingerprints[0]` |
| file_name | text NOT NULL | |
| page_count | int | |
| opened_at, last_activity_at | timestamptz | |

Index: `(pdf_fingerprint)`.

### word_occurrence
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| user_word_id | bigint FK → user_word ON DELETE CASCADE | |
| reading_session_id | bigint FK → reading_session ON DELETE SET NULL | |
| pdf_fingerprint | text NOT NULL | denormalized for "current PDF" queries without joins |
| file_name | text | |
| page_number | int NOT NULL CHECK (page_number ≥ 1) | |
| selected_text | text NOT NULL | original selected form |
| context_sentence | text NOT NULL | ≤ 300 chars (BR-OCC-04) |
| context_hash | text NOT NULL | md5 of normalized sentence (for the unique key) |
| selection_start, selection_end | int | offsets in context_sentence |
| created_at | timestamptz | |

Constraints: `UNIQUE (user_word_id, pdf_fingerprint, page_number, context_hash)` (BR-OCC-02).
Index: `(pdf_fingerprint, user_word_id)`.

### card
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | also the ts-fsrs `cardId` (stable, used as fuzz seed) |
| user_word_id | bigint FK → user_word ON DELETE CASCADE | |
| direction | text CHECK in (`ru_en`,`en_ru`) | |
| fsrs_model | text NOT NULL | `FSRS-6` |
| state | smallint NOT NULL | 0 New, 1 Learning, 2 Review, 3 Relearning |
| due_at | timestamptz NOT NULL | |
| stability | double precision NOT NULL | days |
| difficulty | double precision NOT NULL | 1–10 |
| scheduled_days | double precision NOT NULL | |
| learning_step | int NOT NULL | |
| reps | int NOT NULL | |
| lapses | int NOT NULL | |
| last_review_at | timestamptz | null when New |
| updated_at | timestamptz | |

Constraints: `UNIQUE (user_word_id, direction)`. Indexes: `(direction, state)`, `(direction, due_at)`.
(The exact FSRS column set follows the ts-fsrs 6 `Card` fields; Phase 5 verifies against the installed version.)

### review_log
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| card_id | bigint FK → card ON DELETE CASCADE | |
| attempt_id | bigint FK → attempt ON DELETE SET NULL, UNIQUE | the main-round attempt that caused it |
| rating | smallint CHECK in (1,2,3) | Again/Hard/Good |
| review_time | timestamptz NOT NULL | |
| pre_state, pre_due_at, pre_stability, pre_difficulty, pre_scheduled_days, pre_learning_step, pre_last_review_at, pre_reps, pre_lapses | | pre-review snapshot (rollback, BR-FSRS-06) |
| post_stability, post_difficulty, post_due_at | | convenience for analysis |

Index: `(card_id, review_time)`.

### study_session
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| mode | text CHECK in (`all`,`current_pdf`) | |
| direction | text CHECK in (`ru_en`,`en_ru`,`mixed`) | |
| requested_size | smallint CHECK in (10,20,30,50) | |
| pdf_fingerprint | text | required when mode = `current_pdf` (CHECK) |
| status | text CHECK in (`active`,`completed`,`abandoned`) | |
| phase | text CHECK in (`main`,`retry`,`done`) | |
| retry_queue | bigint[] NOT NULL default `{}` | ordered session_item ids; each at most once (BR-SES-03) |
| current_item_id | bigint | |
| new_card_cap_applied | boolean | for transparency |
| started_at, completed_at, updated_at | timestamptz | |

Constraint: partial unique index `ON study_session ((true)) WHERE status = 'active'` — at most one active session (BR-SES-07).

### study_session_item
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| session_id | bigint FK → study_session ON DELETE CASCADE | |
| card_id | bigint FK → card ON DELETE CASCADE | |
| user_word_id | bigint NOT NULL | denormalized for the uniqueness rule |
| position | smallint NOT NULL | main-round order |
| bucket | text CHECK in (`new`,`due`,`other`) | why it was selected |
| from_current_pdf | boolean | |
| prompt | jsonb NOT NULL | translations/word shown (frozen at selection) |
| hint_used | boolean NOT NULL default false | BR-HINT-02 |
| main_outcome | text | outcome of the first answer |
| fsrs_rating | smallint | rating applied (null until answered) |
| status | text CHECK in (`pending`,`passed`,`failed_pending_retry`,`passed_on_retry`,`skipped`) | |

Constraints: `UNIQUE (session_id, card_id)`, `UNIQUE (session_id, user_word_id)` (BR-SEL-05), `UNIQUE (session_id, position)`.

### attempt
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| client_attempt_id | uuid NOT NULL UNIQUE | idempotency (BR-SES-08) |
| session_id | bigint FK → study_session ON DELETE CASCADE | |
| session_item_id | bigint FK → study_session_item ON DELETE CASCADE | |
| card_id | bigint FK → card ON DELETE CASCADE | |
| user_word_id | bigint NOT NULL | for statistics without joins |
| direction | text | |
| round | text CHECK in (`main`,`retry`) | |
| input_method | text CHECK in (`voice`,`text`,`none`) | `none` for "I don't know" |
| recognized_text | text | top transcript |
| recognized_alternatives | jsonb | `[{transcript, confidence}]` |
| recognition_count | smallint | recordings before confirmation (BR-SES-09) |
| confirmed_answer | text | the evaluated text |
| hint_used | boolean | |
| outcome | text CHECK in (`correct`,`correct_form`,`alternative`,`typo`,`incorrect`,`dont_know`) | |
| matched_answer | text | accepted answer that matched |
| edit_distance | smallint | for typo |
| fsrs_rating | smallint | null for retry attempts |
| created_at | timestamptz | |

Indexes: `(user_word_id, outcome)` (problem words), `(session_id, created_at)`.

### app_settings
Single row: `id smallint PK CHECK (id = 1)`, `settings jsonb NOT NULL` (validated by the Zod settings schema),
`updated_at`.

## 4. Key queries

- **Duplicate check / add**: `INSERT … ON CONFLICT (text_norm) DO NOTHING RETURNING id`, then select existing.
- **Lookup**: `SELECT … FROM dictionary_entry WHERE headword_norm = $1` ∪ entries for
  `SELECT lemma_norm FROM dictionary_form WHERE lang='en' AND form_norm = $1`.
- **Selection candidates**: cards joined to active words having an active practice translation, filtered by
  direction; current-PDF flag via `EXISTS (SELECT 1 FROM word_occurrence o WHERE o.user_word_id = w.id AND o.pdf_fingerprint = $fp)`.
  Retrievability is computed in core (ts-fsrs forgetting curve), not in SQL; candidate count is small (personal vocabulary).
- **Problem words**: `SELECT user_word_id, count(*) FILTER (WHERE outcome IN ('incorrect','dont_know')) …` + well-learned
  filter computed in core.

## 5. Deletion and integrity rules

- Deleting a `user_word` cascades to practice translations, occurrences, cards, review logs, session items and attempts
  (BR-VOC-07). A session whose items are all deleted remains with its status.
- Re-importing a dictionary source deletes and re-inserts that source's dictionary rows only.
- `card` rows are created in the same transaction as their `user_word` (two rows, BR-VOC-09).
- FSRS update + attempt insert + review_log insert + session state update happen in one transaction with
  `SELECT … FOR UPDATE` on the session row.

## 6. Migrations

- `drizzle-kit generate` from `packages/db/src/schema.ts`; SQL files committed under `packages/db/migrations`.
- Custom SQL migrations (extensions, partial unique index, trigram indexes if not expressible) via `drizzle-kit generate --custom`.
- Migrations run on server start in development and via `pnpm db:migrate` otherwise; tests migrate a fresh tmpfs database.
