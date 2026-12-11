# Implementation plan

Status: **Accepted** (2026-12-11). Each phase lists objective, scope, tasks, deliverables, acceptance criteria, required tests and
regression checks. A phase is done when its tests pass, acceptance criteria are met, an independent sub-agent review
(not the author) is resolved, and docs plus `IMPLEMENTATION_STATUS.md` are updated.

**Changes from the proposed order (explained):**
- *Personal Vocabulary* comes **before** the *PDF Reader*: "Add from PDF" needs the vocabulary API (add-or-reuse,
  occurrences, translation snapshot).
- Phases 2 and 5 are split (2a/2b, 5a/5b) to get interim checkpoints.
- The settings **API** moves to Phase 1 (reader zoom and speech settings are needed earlier); Phase 7 keeps the screens.
- A short **speech spike** in Phase 1 checks Web Speech on the owner's Chrome and Edge early, because voice is the
  top priority and the biggest unknown.

| # | Phase | Depends on |
|---|---|---|
| 1 | Foundation, settings API, speech spike | – |
| 2a | Normalization, dictionary schema, Kaikki English import, lookup | 1 |
| 2b | FreeDict merge, Kaikki Russian forms, lexicons, performance | 2a |
| 3 | Personal vocabulary | 2a |
| 4 | PDF reader and vocabulary capture | 3 |
| 5a | Learning core (pure): evaluation, scheduling, selection, session, stats | 2b (facts), 3 |
| 5b | Sessions API | 5a |
| 6 | Voice flashcards UI | 5b |
| 7 | Statistics and settings screens | 5b |
| 8 | Integration, QA, stabilisation | all |

**Global regression rule:** before closing any phase run `pnpm verify` (lint, typecheck, all unit and integration tests)
and every existing e2e spec. Tests never use the real clock (Clock provider) and run FSRS with fuzz disabled.

---

## Phase 1 — Foundation, settings API, speech spike
**Objective:** a runnable, tested skeleton and early answers on speech feasibility.
**Scope/tasks:**
- pnpm workspace (`apps/web`, `apps/server`, `packages/{core,contracts,db,dictionary-import}`), TS strict, ESLint, Prettier, `.nvmrc`.
- Docker Compose: `postgres:18` (volume `/var/lib/postgresql`, port `127.0.0.1:5432`), `postgres-test` (tmpfs, `127.0.0.1:5433`).
- Drizzle setup, migrator on server start (advisory lock), first migration (`pg_trgm`, `app_settings`).
- Fastify: Zod type provider, problem+json errors, Host/Origin security hook, `/api/health`, Clock provider,
  test-only endpoints (`/api/test/clock`, `/api/test/reset`), settings API with defaults merge.
- Nuxt 4 SPA: Tailwind 4, layout, navigation, theme (localStorage mirror), typed `useApi`, dev proxy; production build
  (`nuxi generate`) served by Fastify with SPA fallback.
- Vitest workspace with coverage gate for core; Playwright (Chrome + Edge projects); test DB helper (migrate once,
  transaction/savepoint per test).
- `pnpm verify`; `README.md` setup. GitHub Actions only if D10 is approved.
- **Speech spike** (throw-away page): in the owner's Chrome and Edge record: recognition for en-US and ru-RU (cloud and
  on-device availability via `SpeechRecognition.available`), number of alternatives, `getVoices()` en/ru list.
**Deliverables:** `pnpm dev`, `pnpm build && pnpm start`, `pnpm verify`; spike results in `IMPLEMENTATION_STATUS.md`.
**Acceptance:** health returns ok with DB; theme toggles without flash; deep link reload works in prod mode; requests with
a foreign Host are rejected; settings GET returns defaults on an empty DB.
**Tests:** health; error shapes (400/404/500); Host/Origin hook; SPA fallback vs `/api` 404; settings merge with an old
stored row; test endpoints absent when `NODE_ENV≠test`; Playwright smoke (app loads, theme toggles) in Chrome and Edge.
**Regression:** n/a (first phase).

## Phase 2a — Normalization, dictionary schema, Kaikki English import, lookup
**Objective:** look up English words, forms and expressions locally.
**Tasks:** `core/normalize` (BR-NORM-01..08) and `core/translations` (BR-TRANS); dictionary schema; streaming Kaikki
English importer (entries, senses, examples, IPA, translations, forms, spelling variants, misspellings) with staging +
swap; lookup service (BR-DICT-01..08) incl. phrase-lemma candidate cap and user-word detection; suggest; routes;
About page.
**Deliverables:** `pnpm dict:import --kaikki-en <file|url>`; lookup API; About page.
**Acceptance:** golden output of `pnpm verify:dictionary` for: consider, surroundings, claim (noun + verb), struggle,
overwhelming (adj + form of overwhelm), considered (adj + lemma), claims, colour → color, give up, gave up → give up,
look forward to, take into account, by the way — matches the reviewed expected file.
**Tests:** normalization table tests (accents, ё, stress, ligatures, soft hyphen, NBSP, quotes, dashes, compact keys,
numbers, contractions, article rule); translation parsing (lists, parentheses, placeholders); importer on fixture JSONL
(missing IPA/examples, form-of, alt-of, misspelling, multi-POS, multi-sense, phrases); lookup (exact, compact, lemma,
variant, phrase lemma, proper-noun ranking, possessive, not found + suggestions, too long → 422); rebuild does not touch
personal tables.
**Regression:** Phase 1 suites.

## Phase 2b — FreeDict merge, Russian forms, lexicons, performance
**Tasks:** FreeDict TEI importer + merge; Kaikki Russian forms + aspect pairs; EN/RU lexicons (filtered); full import
timing and DB size (apply the filter fallback if > ~2 GB); `pnpm bench:lookup` with a fixed 200-query list.
**Deliverables:** full import documented (time, size) in the status file; bench output recorded.
**Acceptance:** full import completes; p95 lookup < 150 ms on the owner's machine with the bench list; the sample words
show merged FreeDict translations.
**Tests:** TEI fixture parse (stress marks, parentheses, missing POS); merge dedup; RU form fixture (cases, aspect pair);
lexicon filtering (misspelling/obsolete excluded).
**Regression:** Phase 2a lookup tests and golden output.

## Phase 3 — Personal vocabulary
**Objective:** manage the vocabulary independent of the reader.
**Tasks:** personal schema (user_word, practice_translation, card, reading_session, word_occurrence, review_log);
core FSRS adapter (`createScheduler`, `newCard`); add-or-reuse with snapshot (BR-VOC-01..12); translation editing and
ordering; suspend, reset, delete, text edit; list/search/filter (in-memory with core); Vocabulary list, detail and
Add-word dialog.
**Deliverables:** vocabulary API and screens.
**Acceptance:** no duplicates (incl. `well-known`/`well known`); a not-in-dictionary word becomes needs-translation;
translations editable/reorderable; delete removes everything after confirmation; search works in EN and RU.
**Tests:** duplicate prevention (sequential and concurrent → unique constraint), snapshot scope (headword + POS
selection, cap 4/sense), needs-translation, suspended re-add, suspend/reactivate keeps FSRS, reset writes manual log,
text edit collision, cascade delete, two cards per word, new card fields (S=0, D=0, schedule_status `new`); component
tests (list, translation editor); e2e: manual add → list → detail → edit translation → delete.
**Regression:** Phase 2 suites.

## Phase 4 — PDF reader and vocabulary capture
**Objective:** read a PDF and capture words with context in 1–2 clicks.
**Tasks:** client-only viewer (pdfjs-dist pinned, worker `?url`, `optimizeDeps.exclude`, lazy pages, zoom); page text map;
selection → text/page/sentence/offsets (hyphen join + selection extension, multi-span, cross-page cut, header/footer
exclusion); per-page text-layer check; password/invalid handling; reading-session API + `sessionStorage`; popup
compact/expanded (POS lines, headword switch, POS checkboxes, existing-word state); add with occurrence.
**Fixtures:** generated by a committed script (pdf-lib), licence-free text: simple, two-column, hyphenated line breaks,
ligatures + soft hyphens, header/footer + page numbers, rotated page, mixed scanned cover + text, password-protected,
corrupted file, 500-page file.
**Deliverables:** Reader screen.
**Acceptance:** every fixture behaves as specified; popup < 300 ms after selection on the full dictionary (measured);
occurrence has correct page and sentence; re-adding the same spot does not duplicate.
**Tests:** unit tests of text map and sentence extraction (hyphenation, EOL, multi-span, abbreviations "e.g."/"Mr.",
headers/footers, 300-char truncation with offsets); client pre-checks; integration for occurrence uniqueness and
reading-session copy; e2e per fixture: select word → popup → add new → add existing; drag multi-word; reload keeps current PDF.
**Regression:** Phase 3 vocabulary e2e.

## Phase 5a — Learning core (pure)
**Objective:** correct, fully unit-tested learning logic.
**Tasks:** `core/evaluation` (BR-EVAL, BR-HINT, `requiredFacts` + `evaluateAnswer`); `core/scheduling` (FSRS-6 config,
rating mapping, review-log snapshot, rollback for override, R(now), clock clamp); `core/selection` (BR-SEL incl. limits,
PDF priority, mixed, today exclusion, interleaving formula, tie-breakers); `core/session` (derived phase/current, retry
queue, cap, skip, abandon, summary); `core/stats`.
**Prerequisite:** owner decisions D1, D2, D3, D8, D9.
**Deliverables:** `packages/core` with ≥ 90 % line coverage.
**Acceptance:** every BR-EVAL/BR-HINT/BR-FSRS/BR-SEL/BR-SES/BR-STAT rule has at least one named test.
**Tests:**
- Scheduling: golden FSRS-6 values (New → Again 1 d / Hard 2 d / Good 3 d; lapse stays Review), rating mapping table,
  persistence round-trip (Dates, schedule_status), rollback restores the exact card, clock clamp, fuzz bounds test.
- Evaluation: exact; multiple translations; case; whitespace/punctuation; ё/stress/diacritics; parentheses/lists/
  placeholders; compact keys (email/e-mail); numbers; contractions; article rule (`a few` vs `few`); typo thresholds at
  lengths 3/4/7/8; per-word guard (`clam`, `look onto`, `оказаться`); misspelling still typo (`recieve`); spelling
  variants (colour/color, realise/realize, grey/gray, centre/center, travelled/traveled); EN forms allowed and excluded
  (`considered` ok, `better` for `well` rejected, `lay` for `lie` rejected); RU forms and aspect pairs
  (`рассмотреть`); Latin homoglyphs in Russian; alternative + re-ask outcomes; "I don't know"; empty answer rejected.
- Selection: buckets incl. New not counted as Due; limits (100 New + 30 Due, N=20 → Due included; daily budget);
  PDF priority order; P empty fallback; mixed direction (Due beats New, exact half split); one word per session;
  reviewed-today exclusion; < N and 0 eligible with reasons; interleaving positions; deterministic ties.
- Session: main → retry; multiple failures → single queue entry; re-append order; only item left; retry cap; retry never
  changes FSRS; skip on suspend/delete/reset; abandon; completion; frozen summary.
- Stats: thresholds (S 20.9/21, R 0.799/0.80, New), partition invariant, null percentages, problem ranking ties,
  overridden attempts excluded.
**Regression:** Phase 3 adapter tests.

## Phase 5b — Sessions API
**Tasks:** preview, start (incl. replaceActive and 23505 → 409), active, state, hint, attempts (lock, idempotency order,
facts query), override, finish, summary; word-mutation hooks (BR-VOC-12) under the session lock.
**Acceptance:** an API-level test completes a session with failures, retries, alternative re-ask and override.
**Tests:** idempotent replay after the session advanced; same key different payload → 409; two concurrent starts → one
201 + one 409; ITEM_NOT_CURRENT; delete/suspend a word that is current or queued; resume after reload; clock-advanced
resume (7-day rule); FSRS applied exactly once per item (DB constraint + test).
**Regression:** Phase 5a suites, Phase 3 integration.

## Phase 6 — Voice flashcards UI
**Objective:** the spoken training experience.
**Tasks:** speech adapters (Web Speech, Fake), capability/on-device detection + install flow, synthesizer with voice
selection; Practice setup (preview), session screen state machine (Ready/Listening/Confirm/Result, auto-stop,
auto-listen, no-echo), typing fallback, hint, I-don't-know, alternative re-ask, Accept my answer, keyboard shortcuts,
summary, continue flow, privacy notices.
**Deliverables:** Practice screens.
**Acceptance:** full RU→EN, EN→RU and mixed sessions with the fake recognizer; manual check in the owner's real Chrome
and Edge recorded in the status file (incl. mic denied and no-speech); no attempt is sent before Confirm.
**Tests:** state-machine unit tests (error mapping, 3-failure fallback, session-wide typing on `not-allowed`, no start
while speaking, empty result); e2e (fake): full session; re-record; choose alternative transcript; typing fallback; wrong
answer → retry → completion; mixed session asserts recognizer `lang` per card; reload/resume; two tabs → "updated in
another tab"; network assertion that `/attempts` is called only after Confirm.
**Regression:** Phase 5b API tests, Phase 4 e2e.

## Phase 7 — Statistics and settings screens
**Objective:** progress view and preferences UI.
**Tasks:** stats service + screen (overview, problem words, empty states); settings screen (all fields) and their effect
(theme, defaults in Practice setup, speech locales/voices/rate/auto-play/auto-listen, reader zoom, time zone, new cards
per day).
**Deliverables:** Statistics and Settings screens.
**Acceptance:** stats equal hand-computed fixture values; each setting has a test showing its effect.
**Tests:** stats API on seeded data with the test clock; e2e: finish a session (seeded mature cards) → stats change;
settings persist across reload and apply in each listed place.
**Regression:** Phase 6 e2e.

## Phase 8 — Integration, QA, stabilisation
**Objective:** a reliable MVP the owner can use daily.
**Tasks:** full journey e2e (open PDF → add 5 words → practise → retry → stats) in Chrome and Edge; performance re-check
(bench, popup latency, attempt latency < 200 ms p95); accessibility (axe-core: no serious/critical issues on all routes;
keyboard-only practice); backup/restore round-trip; bug fixing; docs final pass; independent code review.
**Deliverables:** release notes in the status file.
**Acceptance:** all suites green; no open critical/major bugs; docs checked against code by the reviewer; owner sign-off.
**Tests:** the journey e2e; backup/restore test; axe run.
**Regression:** everything.
