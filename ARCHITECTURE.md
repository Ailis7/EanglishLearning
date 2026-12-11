# Architecture

Status: **Proposed** (awaiting owner approval). Versions verified on 2026-12-11 from the npm registry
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
| Runtime | Node.js **24 LTS** | Required by ts-fsrs 6 (≥24); supported by Nuxt 4.7 |
| Package manager | pnpm workspaces | Simple monorepo with shared packages |
| Language | TypeScript (strict) | Shared types front/back |
| Frontend | **Nuxt 4** (4.7.x), Vue 3.5, `ssr: false` | Nuxt 3 reached end of life on 2026-07-31; SPA mode avoids SSR issues with PDF.js and browser speech APIs, and a local app gains nothing from SSR |
| Styling | Tailwind CSS 4 via `@tailwindcss/vite` | Fast, consistent styling; light/dark via `dark:` class strategy |
| State | Pinia | Standard for Vue; small stores |
| PDF | `pdfjs-dist` **6.5.x** (pinned exact), own `TextLayer`-based renderer | Direct access to text items for page/sentence extraction; worker via Vite `?url` |
| Backend | **Fastify 5** + `fastify-type-provider-zod` | Lightweight, `inject()` for fast HTTP tests, Zod integration |
| Validation | **Zod 4** in `packages/contracts` | One schema for server validation and typed client |
| Database | **PostgreSQL 18** (official Docker image) with `pg_trgm`, `unaccent` | Mature; trigram search for suggestions; 19.0 is too new |
| ORM / migrations | **Drizzle ORM 0.45.x** + drizzle-kit 0.31.x, driver `pg` (node-postgres) | TS-first schema, SQL-like queries, generated SQL migrations; 1.0 is still RC — upgrade when GA |
| Spaced repetition | **ts-fsrs 6.x** (MIT), FSRS-6 pinned | Only maintained full-featured TS implementation; rollback, forget, reschedule |
| Speech | Web Speech API (`SpeechRecognition`, `speechSynthesis`) behind adapters | Free, built-in; replaceable by Whisper.cpp later |
| Tests | Vitest, Playwright, real Postgres in Docker (`db-test` service, tmpfs) | Fast unit tests; realistic integration; e2e with fake speech |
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
- `packages/contracts` is the only shared type surface between web and server.

## 5. Key flows

### Lookup
web selection → `GET /api/dictionary/lookup?q=` → service: `normalizeKey` → exact / form → lemma / phrase lemma
(SQL on `dictionary_entry.headword_norm`, `dictionary_form.form_norm`) → trigram suggestions if empty →
response includes existing user word (by `text_norm`).

### Add word
`POST /api/words` → transaction: find user word by `text_norm` → create (with translation snapshot and two
New cards via core FSRS adapter) or reuse → upsert occurrence → return `{word, created}`.

### Answer
`POST /api/study-sessions/:id/attempts` → transaction with row lock on the session → idempotency check →
load card + accepted answers + form tables → `core.evaluateAnswer` → `core.ratingFor` → if main round and first
answer: `core.schedule(card, rating, now)` → update card, insert review log → `core.advanceSession` →
persist item/queue state → return evaluation + next item.

## 6. Dictionary data pipeline

`pnpm dict:import --source kaikki-en|kaikki-ru-forms|freedict-eng-rus [--file path]`:
1. Download into `data/dictionaries/` (git-ignored) or use a local file; verify checksum when published.
2. Stream-parse (JSONL line by line; TEI with a streaming XML parser) — never load the 3.4 GB file in memory.
3. Map to staging tables, then swap in one transaction per source (delete old rows of that source, insert new).
4. Record source version, licence and attribution in `dictionary_source`.
5. Run verification queries (sample words: consider, surroundings, claim, struggle, overwhelming, give up …).

Kaikki English is filtered on import: keep `lang_code = "en"` entries with at least one gloss or Russian
translation, plus form-of entries (stored only as form→lemma mappings). Expected DB size is to be measured in
Phase 2 (**OPEN**: if it exceeds ~2 GB, restrict to entries with Russian translations plus their forms).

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
  recording, `interimResults` on for live feedback, `maxAlternatives = 3`; uses `processLocally = true` when
  `SpeechRecognition.available()` returns `available` and the setting "prefer on-device" is on.
- `FakeRecognizer`: scripted results for Playwright, enabled by `?speech=fake` in development/test builds only.
- Grading never depends on recognizer internals: the user confirms one transcript (or picks one of the alternatives).

## 8. PDF architecture

- `pdfjs-dist` loaded dynamically in a client-only component; worker via `pdf.worker.min.mjs?url`.
- File loaded with `file.arrayBuffer()` → `getDocument({ data })`; nothing is uploaded.
- Each page: canvas + `TextLayer` rendered lazily (IntersectionObserver); wrapper has `data-page-number`.
- A per-page **text map** (concatenated `textContentItemsStr`, span → offset, `hasEOL` → newline) is used to:
  rebuild selected text robustly, join hyphenated line breaks, find the sentence with `Intl.Segmenter`, and
  compute offsets.
- `pdf.fingerprints[0]` identifies the document for "current PDF" mode.

## 9. Cross-cutting concerns

- **Time**: server clock; all timestamps `timestamptz`; user-facing dates formatted in the browser's time zone.
  FSRS-6 counts days by UTC calendar date (documented library behaviour); acceptable for this user.
- **Errors**: problem+json (see `API_SPEC.md`); web shows toasts for recoverable errors.
- **Security**: server binds to `127.0.0.1` only; no auth (single local user); CORS disabled (same origin via
  Nuxt dev proxy / static build served by Fastify in production mode).
- **Production-like local run**: `pnpm build` → Fastify serves the Nuxt static output and `/api` on one port.
- **Backups**: `pnpm db:backup` runs `pg_dump` of personal tables (dictionary can be re-imported).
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
| ts-fsrs v6 recent breaking release | API churn | Isolate behind `core/scheduling` adapter; pin version; tests |
