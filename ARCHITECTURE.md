# Architecture

Status: **Accepted** (2026-12-11) (awaiting owner approval). Versions verified on 2026-12-11 from the npm registry
and official sources (see `docs/research/RESEARCH_NOTES.md`).

## 1. Overview

A local, single-user web app: a Nuxt single-page frontend, a Fastify API, PostgreSQL in Docker,
and a framework-free domain core shared by the server and tests.

```
 Browser (Chrome/Edge)                                   Local machine
┌───────────────────────────────────────────┐   HTTP   ┌──────────────────────────┐   SQL   ┌──────────────┐
│ apps/web (Nuxt 4, SPA)                     │ /api/* → │ apps/server (Fastify 5)  │ ──────► │ PostgreSQL 18 │
│  • PDF reader (pdfjs-dist, client only)    │          │  • routes + Zod contracts│         │ (Docker)      │
│  • Speech adapters (Web Speech API)        │          │  • services (use cases)  │         └──────────────┘
│  • Pinia stores, UI                        │          │  • packages/core (domain)│
└───────────────────────────────────────────┘          │  • packages/db (Drizzle) │
        ▲ PDF file never leaves the browser             └──────────────────────────┘
        ▲ audio → Google/Microsoft (cloud STT) unless on-device recognition is used
                                                         packages/dictionary-import (CLI) → downloads Kaikki/FreeDict → DB
```

## 2. Technology stack

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node.js **26 LTS** (Active LTS since 2026-10-28, supported to 2029-04-30), `engines: ">=26.15.0 <27"`, `.nvmrc` | Newest LTS; ts-fsrs 6 needs ≥ 24; Nuxt 4.7.1 supports ≥ 26 |
| Package manager | pnpm workspaces | Simple monorepo with shared packages |
| Language | TypeScript (strict) | Shared types front/back |
| Frontend | **Nuxt 4** (4.7.x), Vue 3.5, `ssr: false`, built with `nuxi generate` | Nuxt 3 reached end of life on 2026-07-31; SPA mode avoids SSR issues with PDF.js and browser speech APIs; Nuxt kept (owner's proposal) for file routing, auto-imports and modules such as color-mode. Honest alternative: plain Vue 3 + Vite + Vue Router would be slightly simpler (ADR-0002) |
| Styling | Tailwind CSS 4 via `@tailwindcss/vite` | Fast, consistent styling; light/dark via `dark:` class strategy |
| State | Pinia | Standard for Vue; small stores |
| PDF | `pdfjs-dist` **6.5.x** (pinned exact), own `TextLayer`-based renderer | Direct access to text items for page/sentence extraction; worker via Vite `?url` |
| Backend | **Fastify 5** + `fastify-type-provider-zod` | Lightweight, `inject()` for fast HTTP tests, Zod integration |
| Validation | **Zod 4** in `packages/contracts` | One schema for server validation and typed client |
| Database | **PostgreSQL 18** (official Docker image) with `pg_trgm` | Mature; trigram search for suggestions; 19.0 (Nov 2026) is too new |
| ORM / migrations | **Drizzle ORM 0.45.x** + drizzle-kit 0.31.x, driver `pg` (node-postgres) | TS-first schema, SQL-like queries, generated SQL migrations; 1.0 is still RC — upgrade when GA |
| Spaced repetition | **ts-fsrs 6.x** (MIT), FSRS-6 pinned | Only maintained full-featured TS implementation; rollback, forget, reschedule |
| Speech | Web Speech API (`SpeechRecognition`, `speechSynthesis`) behind adapters | Free, built-in; replaceable by Whisper.cpp later |
| Tests | Vitest (coverage gate ≥ 90 % for `packages/core`), Playwright (Chrome + Edge projects), axe-core, real Postgres in Docker (`postgres-test`, tmpfs) | Fast unit tests; realistic integration; e2e with fake speech |
| Automation | `pnpm verify` (lint, typecheck, unit, integration) run locally; GitHub Actions only if approved (D10) | No cloud service without approval |
| Lint/format | ESLint (flat) + Prettier | Standard |

**Alternative considered: Nuxt server routes (Nitro) instead of Fastify.** Equally viable because all logic is in
`packages/core`; Fastify was kept (as originally proposed) for its stable plugin model, `inject()` testing and
independence from the Nitro v2→v3 transition. Cost: a second process and a dev proxy. See ADR-0001.

## 3. Repository layout

```
/
├─ apps/
│  ├─ web/                  Nuxt 4 SPA
│  │  ├─ app/pages/         reader, vocabulary, practice, stats, settings, about
│  │  ├─ app/components/    reader/, popup/, vocabulary/, practice/, stats/, ui/
│  │  ├─ app/composables/   useApi, useSpeechRecognizer, useSpeechSynthesizer, usePdfDocument …
│  │  ├─ app/lib/pdf/       text-layer mapping, selection → {text, page, sentence, offsets}
│  │  ├─ app/lib/speech/    SpeechRecognizer/SpeechSynthesizer interfaces + web-speech + fake adapters
│  │  └─ tests/             component tests
│  └─ server/               Fastify 5
│     ├─ src/routes/        thin HTTP adapters (validate → call service → map result)
│     ├─ src/services/      use cases: lookup, vocabulary, sessions, stats, settings
│     └─ tests/             route + service integration tests
├─ packages/
│  ├─ core/                 pure domain logic (no I/O)
│  │  ├─ normalize/         BR-NORM
│  │  ├─ evaluation/        BR-EVAL, BR-HINT
│  │  ├─ scheduling/        ts-fsrs adapter, rating mapping (BR-FSRS)
│  │  ├─ selection/         card selection (BR-SEL)
│  │  ├─ session/           session state machine, retry queue (BR-SES)
│  │  └─ stats/             well-learned, retention, problem ranking (BR-STAT)
│  ├─ contracts/            Zod schemas + inferred types for every endpoint
│  ├─ db/                   Drizzle schema, migrations, repositories, test helpers
│  └─ dictionary-import/    CLI: download, parse (Kaikki JSONL, FreeDict TEI), load, verify
├─ docker-compose.yml       postgres (dev) + postgres-test (tmpfs)
├─ docs/adr/, docs/research/
└─ *.md                     project documentation
```

## 4. Module boundaries

- `packages/core` depends on nothing but `ts-fsrs` and small pure utilities. It receives data as plain
  objects and returns decisions (evaluation result, next queue state, FSRS card update, selection list).
  It never reads the clock (receives `now`) and never touches the database.
- `packages/db` exposes repositories (functions taking a Drizzle transaction). No business rules inside.
- `apps/server/services` orchestrate: load data via repositories → call core → persist in one transaction.
- `apps/web` never computes scheduling or evaluation; it renders server results. It owns browser-only
  concerns: PDF rendering/selection, speech capture/synthesis, theme.
- `packages/contracts` is the only shared type surface between web and server. It owns the shared literal unions
  (`Direction`, `Outcome`, `Rating`, `Lifecycle`, `Learning`); `core` imports these types only.
  Import rule: `web → contracts`; `server → contracts, core, db`; `db → contracts (types)`; `core → contracts (types), ts-fsrs`.
- The FSRS scheduler is created once at server start (`await createScheduler()`, async in ts-fsrs 6) and injected
  into services; core functions receive it as a parameter.
- Time comes from a `Clock` provider (`now()`), injected everywhere; the test build can set it (`/api/test/clock`).

## 5. Key flows

### Lookup
web selection → `GET /api/dictionary/lookup?q=` → service: `normalizeKey` → exact / form → lemma / phrase lemma
(SQL on `dictionary_entry.headword_norm`, `dictionary_form.form_norm`) → trigram suggestions if empty →
response includes existing user word (by `text_norm`).

### Add word
`POST /api/words` → transaction: find user word by `text_norm` → create (with translation snapshot and two
New cards via core FSRS adapter) or reuse → upsert occurrence → return `{word, created}`.

### Answer
`POST /api/study-sessions/:id/attempts` → transaction, `SELECT … FOR UPDATE` on the session → idempotency lookup
(BR-SES-10) → load the item (frozen prompt and accepted variants) and card →
1. `core.requiredFacts(item, answer)` returns the normalized answer tokens to look up;
2. the service runs **one** batched query for those tokens: lemmas/forms/spelling variants (`dictionary_form`),
   lexicon membership (`dictionary_lexicon`), and for `ru_en` the headwords that carry a prompted translation;
3. `core.evaluateAnswer(item, answer, facts)` — pure — returns the outcome;
→ `core.ratingFor(...)` → if it is the item's rating moment: `core.schedule(scheduler, card, rating, now)` → update card,
insert review log → `core.advanceSession(...)` (item status, retry_seq) → insert attempt → return evaluation + state.
Dictionary tables are never loaded wholesale.

## 6. Dictionary data pipeline

`pnpm dict:import --kaikki-en <src> [--freedict <src>] [--kaikki-ru <src>]` (`<src>` = file, URL or `default`;
`pnpm dict:import:all` = all three defaults) always rebuilds the **whole** dictionary (it is derived data) in a fixed
order: Kaikki English → FreeDict merge → Kaikki Russian forms → lexicons.
1. Download into `data/dictionaries/` (git-ignored; reused on the next run unless `--refresh`) or use local files;
   gzip and xz input is detected and decompressed while streaming (Kaikki publishes a 0.5 GB `.jsonl.gz` of the 3.4 GB
   file; FreeDict publishes the TEI in a `.src.tar.xz`, read with a small WebAssembly xz decoder and a built-in tar
   reader, so no system `tar`/`xz` is needed on Windows). `--freedict default` takes the newest release directory on
   download.freedict.org and verifies the published SHA-512.
2. Stream-parse (JSONL line by line; TEI entry by entry with a small tag tokenizer: the WikDict export is flat and
   regular) — never load the 3.4 GB file into memory.
3. Bulk-load (`COPY`) into copies of the dictionary tables in a separate schema `dict_build`
   (`CREATE TABLE … (LIKE public.… INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`, no keys or indexes), then recreate the
   migrated tables' keys, indexes and foreign keys there under the same names (read from the catalog, so later
   migrations are followed automatically), `ANALYZE`, and swap with `ALTER TABLE … SET SCHEMA` (public → `dict_old`,
   `dict_build` → public) in one short transaction. Lookups keep working during an import; a failed import leaves the
   current dictionary untouched. A PostgreSQL advisory lock prevents two imports at once.
4. Record source versions, licences and attribution in `dictionary_source`.
5. `pnpm verify:dictionary` prints golden output for the sample words (consider, surroundings, claim, struggle,
   overwhelming, considered, colour, give up, look forward to …) to compare with the stored expected file.
   `pnpm bench:lookup` runs a fixed list of 200 queries (`apps/server/bench/lookup-queries.txt`) and prints p50/p95.
Tests use the importer with small fixture files.

FreeDict merge (DATABASE.md §2): a FreeDict sense goes to the Kaikki sense whose translations carry the same table
label, else to the definition matched by words (as for Kaikki labels), else it becomes a translation-only sense.
A FreeDict entry whose headword Kaikki has only under another part of speech is skipped; one whose headword Kaikki
lacks becomes a new entry. Translations that Kaikki already has anywhere for the headword (any part of speech, parentheses ignored) are not added:
WikDict repeats a headword's general translation under unrelated senses (`color` → цвет under "become red"), so a
per-sense check would add noise. Kaikki Russian: inflection-table cells become `inflection` links (old-orthography and
multi-word cells skipped), head-line perfective/imperfective partners become `aspect_pair` links, form-of senses of
inflected forms become `inflection` links (diminutives and other derived words do not).

Kaikki English is filtered on import: keep `lang_code = "en"` entries with at least one gloss or Russian
translation, plus form-of entries (stored only as form→lemma mappings). Also skipped: affixes, symbols and
characters, headwords over 80 characters, misspelling and "alternative spelling of" senses (stored as form links,
BR-DICT-06); abbreviations stay as entries. A spelling-variant link is dropped when its form is itself a headword with more
Russian translations than the target (Wiktionary lists `color` ↔ `colour` both ways, and `claim` on the rare `cleam`). Expected DB size is to be measured in
Phase 2: 1.16 GB with all three sources (Phase 2b), below the ~2 GB threshold, so no filter is applied.

## 7. Speech architecture

```ts
interface SpeechRecognizer {           // apps/web/app/lib/speech
  readonly id: 'web-speech' | 'fake' | 'whisper-local'
  capabilities(lang: string): Promise<{ available: boolean; local: boolean; installable: boolean }>
  prepare?(lang: string): Promise<boolean>          // on-device language pack install (needs a click)
  recognize(opts: { lang: string; maxAlternatives?: number; signal?: AbortSignal }): Promise<RecognitionOutcome>
}
type RecognitionOutcome =
  | { kind: 'result'; alternatives: { transcript: string; confidence: number | null }[] }
  | { kind: 'error'; code: 'not-allowed' | 'no-speech' | 'network' | 'audio-capture' | 'language-not-supported'
      | 'service-not-allowed' | 'aborted' | 'unsupported' | 'unknown' }
interface SpeechSynthesizer {
  voices(lang?: string): Promise<{ name: string; lang: string; local: boolean }[]>
  speak(text: string, o: { lang: string; voiceName?: string; rate?: number }): Promise<void>
  cancel(): void
}
```
- `WebSpeechRecognizer`: `window.SpeechRecognition ?? window.webkitSpeechRecognition`, a new instance per
  recording, `continuous = false` (the engine stops at end of speech), `interimResults` on for live feedback,
  `maxAlternatives = 3`; uses `processLocally = true` when `SpeechRecognition.available()` returns `available` and the
  setting "prefer on-device" is on. Never starts while `speechSynthesis.speaking` (no echo). An empty transcript is
  reported as `no-speech`. `not-allowed`, `audio-capture` and `unsupported` switch the whole session to typing.
- `FakeRecognizer`: scripted results for Playwright, compiled in only when `NUXT_PUBLIC_SPEECH_FAKE=1` (test builds);
  a test asserts it is absent from the production bundle. It records the `lang` of each start for assertions.
- Grading never depends on recognizer internals: the user confirms one transcript (or picks one of the alternatives).

## 8. PDF architecture

- `pdfjs-dist` loaded dynamically in a client-only component; worker via `pdf.worker.min.mjs?url`.
- File loaded with `file.arrayBuffer()` → `getDocument({ data })`; nothing is uploaded.
- Each page: canvas + `TextLayer` rendered lazily (IntersectionObserver); wrapper has `data-page-number`.
- A per-page **text map** (concatenated `textContentItemsStr`, span → offset, `hasEOL` → newline) is used to:
  rebuild selected text robustly, join hyphenated line breaks, find the sentence with `Intl.Segmenter`, and
  compute offsets.
- `pdf.fingerprints[0]` (+ page count and file size) identifies the document for "current PDF" mode; the reading
  session id is kept in `sessionStorage` (BR-OCC-04).
- Vite: `optimizeDeps.exclude: ['pdfjs-dist']`; worker imported from the same pinned package
  (`pdfjs-dist/build/pdf.worker.min.mjs?url`); a Playwright smoke test loads a PDF in the **production** build.
- Text-layer presence is checked per page (notice per page; global banner only if none of the first pages has text).
- Password-protected PDFs: PDF.js `onPassword` → password dialog (never sent to the server). Invalid files →
  "Can't open this file".

## 9. Cross-cutting concerns

- **Time**: server clock; all timestamps `timestamptz`; user-facing dates formatted in the browser's time zone.
  FSRS-6 counts days by UTC calendar date (documented library behaviour); acceptable for this user.
- **Errors**: problem+json (see `API_SPEC.md`); web shows toasts for recoverable errors.
- **Security** (single local user, no auth):
  - Fastify binds to `127.0.0.1` only.
  - An `onRequest` hook rejects any `Host` other than `localhost:<port>` / `127.0.0.1:<port>` (DNS-rebinding defence)
    and, on mutating requests, any `Origin` that is not the app's own; mutating requests require JSON content type.
  - Docker Compose publishes Postgres only on `127.0.0.1` (dev `5432`, test `5433`).
  - No CORS (same origin).
- **Run modes**:
  - Development: `pnpm dev` runs Nuxt dev server (`:3000`) with `routeRules: { '/api/**': { proxy: 'http://127.0.0.1:3001/api/**' } }`
    and Fastify (`:3001`). Note: dev and prod are different origins, so microphone permission and browser storage differ.
  - Local "production": `pnpm build` = `nuxi generate` + server build; `pnpm start` = Fastify serving `.output/public`
    via `@fastify/static` with an SPA fallback (non-`/api` GET → `index.html`; `/api/*` 404s stay problem+json),
    hashed `_nuxt/*` assets immutable, `index.html` no-cache.
  - The server applies migrations on start (advisory lock) and fails fast with a clear message.
- **Backups**: `pnpm db:backup` → `docker compose exec postgres pg_dump -Fc --exclude-table-data='dictionary_*'`;
  `pnpm db:restore <file>`; restore tested in Phase 8.
- **Theme**: the DB is the source of truth; `theme` is mirrored to `localStorage` and applied by an inline head script
  to avoid a flash of the wrong theme.
- **Logging**: Fastify pino logger, info level; no telemetry.

## 10. Important decisions (ADRs)

| ADR | Decision |
|---|---|
| 0001 | Monorepo with framework-free core; Fastify API |
| 0002 | Nuxt 4 in SPA mode (not Nuxt 3) |
| 0003 | PostgreSQL 18 + Drizzle 0.45 + node-postgres |
| 0004 | Dictionary sources, licensing and import strategy |
| 0005 | FSRS via ts-fsrs, FSRS-6, one review per card per session |
| 0006 | One card per (word, direction); RU→EN is the reference for statistics |
| 0007 | Speech adapters over Web Speech API; privacy limitation |
| 0008 | PDF.js custom text-layer renderer; PDF stays client-side |
| 0009 | Practice translations snapshot separate from dictionary data |
| 0010 | Answer evaluation as a pure, rule-based module |

## 11. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Cloud speech recognition outages (Edge 2026) / privacy | Voice practice unavailable | Typing fallback; Chrome primary; on-device when available; Whisper adapter later |
| Russian on-device recognition unavailable | EN→RU audio goes to cloud | Documented; setting shows current mode |
| Wiktionary translation gaps | Valid answers rejected | Editable practice translations; `alternative` outcome; user adds translations |
| Kaikki dump size (3.4 GB) | Slow import, big DB | Streaming import, filtering, measured in Phase 2 |
| pdfjs-dist 6 needs Chrome 147+ | Old browsers fail | Target current Chrome/Edge; legacy build if needed |
| Drizzle 1.0 RC churn | Migration rework | Pin 0.45.x; upgrade deliberately |
| Same-day re-reviews across sessions inflate FSRS | Over-optimistic schedule | One review per card per local day (BR-FSRS-04) |
| Rule-based evaluation rejects valid answers | Unfair Again ratings | Spelling variants, aspect pairs, translation parsing, "Accept my answer" (D9) |
| ts-fsrs v6 recent breaking release | API churn | Isolate behind `core/scheduling` adapter; pin version; tests |
