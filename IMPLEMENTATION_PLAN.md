# Implementation plan

Status: **Proposed**. Each phase ends with: all listed tests green, acceptance criteria met, independent review by
a sub-agent that did not write the code, docs and `IMPLEMENTATION_STATUS.md` updated.

**Change from the proposed order:** *Personal Vocabulary* (backend + list) comes **before** the *PDF Reader*,
because "Add from PDF" needs the vocabulary API (add-or-reuse, occurrences). The pure learning core
(evaluation, FSRS adapter) is independent and may be started in parallel with Phase 3 by a separate agent.

| # | Phase | Depends on |
|---|---|---|
| 1 | Foundation and infrastructure | – |
| 2 | Dictionary data and Dictionary Engine | 1 |
| 3 | Personal Vocabulary | 2 |
| 4 | PDF Reader and vocabulary capture | 3 |
| 5 | Learning Engine (core + sessions API) | 3 |
| 6 | Voice Flashcards (UI + speech) | 5 |
| 7 | Statistics and Settings | 5 |
| 8 | Integration, QA, stabilisation | all |

Regression rule for every phase: run the full unit + integration suites and all existing e2e specs before
marking the phase done.

---

## Phase 1 — Foundation and infrastructure
**Objective:** a runnable, tested skeleton.
**Scope/tasks:**
- pnpm workspace: `apps/web`, `apps/server`, `packages/{core,contracts,db,dictionary-import}`; TS strict, ESLint, Prettier.
- Docker Compose: `postgres:18` (volume `/var/lib/postgresql`), `postgres-test` (tmpfs). `.env.example`.
- Drizzle setup, first custom migration (`pg_trgm`, `unaccent`), `app_settings` table.
- Fastify app with Zod type provider, problem+json error handler, `/api/health`, bind `127.0.0.1`.
- Nuxt 4 SPA with Tailwind 4, layout, navigation, theme toggle, `useApi` typed client; dev proxy `/api`.
- Vitest workspaces, Playwright config, test DB helper (migrate fresh DB, transaction per test).
- GitHub Actions CI (free tier, public/private repo minutes): lint, typecheck, unit, integration (service container).
- `README.md` with setup commands.
**Deliverables:** `pnpm dev` runs web+server+db; `pnpm test` runs all suites.
**Acceptance:** health endpoint returns ok with DB; web shows navigation and theme switch; CI green.
**Tests:** health route test; error handler test (400/404/500 shapes); one Playwright smoke test (app loads, theme toggles).

## Phase 2 — Dictionary data and Dictionary Engine
**Objective:** a local dictionary with fast lookup of words, forms and expressions.
**Tasks:**
- `core/normalize` (BR-NORM-01..04) with exhaustive unit tests.
- Dictionary schema + migrations (`dictionary_*`).
- Importers (streaming): Kaikki English JSONL → entries/senses/translations/forms; FreeDict eng-rus TEI → extra
  translations merged by (headword_norm, pos); Kaikki Russian → `dictionary_form (lang='ru')` only.
- Import CLI: download to `data/dictionaries/` (git-ignored), checksum where available, source metadata, swap per source.
- Measure DB size/time on the full import; apply the filter fallback if > ~2 GB (ARCHITECTURE §6).
- Lookup service (BR-DICT-01..05), suggest service, `/api/dictionary/*` routes, `/about` attribution page.
**Acceptance:** lookups for the sample set return expected data (see Research notes §2): consider, surroundings,
claim (noun+verb), struggle (noun+verb), overwhelming (adj + form of overwhelm), considered → consider + adj,
claims → claim, give up, look forward to, take into account, by the way; p95 lookup < 150 ms on full data.
**Tests:** normalization; importer parsing on small fixture files (JSONL + TEI + RU forms) incl. missing IPA/examples,
stress marks, parentheses; lookup integration (exact, lemma, phrase lemma, not found + suggestions, multiple POS,
multiple senses/translations); re-import does not touch personal tables.

## Phase 3 — Personal Vocabulary
**Objective:** manage the personal vocabulary independent of the reader.
**Tasks:** personal schema (user_word, practice_translation, card, reading_session, word_occurrence); core FSRS adapter
`newCard`; add-or-reuse service with translation snapshot and two cards (BR-VOC-01..10); translation editing; suspend,
reset, delete; list/search/filter API; Vocabulary list + detail + Add-word dialog UI.
**Acceptance:** adding an existing word never duplicates; not-in-dictionary word saved as needs translation;
translations editable; delete removes everything after confirmation; search works for EN and RU.
**Tests:** duplicate prevention (incl. concurrent adds → unique constraint), snapshot creation, needs-translation rule,
suspend/reactivate keeps FSRS state, cascade delete, search/filter queries; component tests for list and editor; e2e: manual add → appears in list.

## Phase 4 — PDF Reader and vocabulary capture
**Objective:** read a PDF and capture words with context in 1–2 clicks.
**Tasks:** client-only `PdfViewer` (pdfjs-dist 6.5 pinned, worker `?url`, lazy pages, zoom); page text map;
selection → text/page/sentence/offsets (hyphen join, multi-span, cross-page cut); reading-session API; popup
compact/expanded; add with occurrence; "already in vocabulary" status; no-text-layer banner.
**Acceptance:** double-click and drag selections work on the fixture PDFs; popup < 300 ms after selection on full
dictionary; occurrence has correct page and sentence; re-adding the same spot does not duplicate.
**Tests:** unit tests of text-map/sentence extraction with synthetic text items (hyphenation, EOL, multi-span,
punctuation, abbreviations like "e.g."); integration for occurrences uniqueness; e2e with fixture PDFs
(simple text, two-column, hyphenated line breaks, scanned → banner): select → popup → add new → add existing.

## Phase 5 — Learning Engine
**Objective:** correct, tested scheduling, evaluation, selection and session logic, exposed via API.
**Tasks:** `core/evaluation` (BR-EVAL, BR-HINT) with form tables injected; `core/scheduling` (ts-fsrs 6, FSRS-6
config, rating mapping, review-log snapshot, rollback); `core/selection` (BR-SEL incl. cap, PDF priority, mixed,
interleaving); `core/session` state machine (main/retry, BR-SES); `core/stats` helpers; sessions API with
transaction + row lock + idempotency.
**Acceptance:** every BR-EVAL/BR-FSRS/BR-SEL/BR-SES rule has at least one named test; one FSRS review per card per
session proven by tests; API flow test completes a session with retries.
**Tests:** see AGENTS §7 list — rating mapping, scheduling updates (Again/Hard/Good on New and Review cards with fixed
`now`), new-card init, persistence round-trip (Date rehydration), retry behaviour (multiple failures → single queue
entry, no FSRS change), selection priority/duplicates/PDF mode/mixed/cap/edge cases (empty, < N, all suspended),
session completion and early finish, idempotent resubmission; evaluation: exact, multiple translations, case,
whitespace/punctuation, ё/stress, parentheses variants, typo thresholds by length, real-word guard, multi-word,
English and Russian forms, alternative outcome, empty answer, "I don't know".

## Phase 6 — Voice Flashcards
**Objective:** the spoken training experience.
**Tasks:** speech adapters (Web Speech, Fake), capability detection + on-device preference + install flow, synthesizer
with voice selection; Practice setup, session screen state machine (Ready/Listening/Confirm/Result), typing fallback,
hints, I-don't-know, keyboard shortcuts, summary screen, continue-session flow; privacy notices.
**Acceptance:** full RU→EN and EN→RU sessions with the fake recognizer; manual check in real Chrome and Edge
(recorded in status doc) incl. mic denied and no-speech; recognition errors never produce a graded attempt without confirmation.
**Tests:** unit tests for the VoiceAnswer state machine and error mapping; e2e (fake recognizer): full session,
re-record before confirm, choose alternative, typing fallback after 3 failures, wrong answer → retry round → completion,
resume after reload.

## Phase 7 — Statistics and Settings
**Tasks:** stats service (BR-STAT), stats screen, settings API + screen (theme, defaults, speech, reader), apply
settings across screens.
**Acceptance:** stats match hand-computed fixtures; settings persist and apply.
**Tests:** well-learned threshold boundaries (S = 20.9/21, R = 0.899/0.9, state ≠ Review), retention mean, problem
ranking and exclusion of well-learned; settings validation; e2e: finish a session → stats change.

## Phase 8 — Integration, QA, stabilisation
**Tasks:** full e2e journey (open PDF → add 5 words → practise → retry → stats); performance check with full
dictionary; accessibility pass; backup/restore check; bug fixing; docs final pass; independent code review.
**Acceptance:** all suites green; no open critical bugs; docs match the code; owner sign-off.
