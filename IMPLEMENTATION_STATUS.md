# Implementation status

_Last updated: 2026-12-12_

## Current phase

**Phase 4 — PDF reader and vocabulary capture: done (2026-12-12), verified in the container (Chromium).** Owner's
manual check in Chrome with his own PDFs is pending. Next: Phase 5a (learning core).
Phase 3 — Personal vocabulary: done (2026-12-12), verified in the container and CI. The owner postponed his own
manual check and asked to continue; issues found later are fixed then.
Phase 2b — FreeDict merge, Kaikki Russian forms, lexicons, performance: done (2026-12-12). Owner's machine:
`pnpm bench:lookup` OK (p95 below 150 ms, slowest query 15.2 ms); the changed golden file was approved by the owner.
Next: Phase 3 (personal vocabulary).
Phase 2a — Normalization, dictionary schema, Kaikki English import, lookup: done (2026-12-12).
Phase 1 — Foundation, settings API, speech spike: done (2026-12-12).
Phase 0 (discovery and documentation) was approved on 2026-12-11.

## Completed

- [x] Repository inspected: empty repository (no code, config or conventions to preserve).
- [x] Requirements analysed (gaps, ambiguities, risks → Open decisions and `docs/research/RESEARCH_NOTES.md` §6).
- [x] Research: FSRS libraries, FreeDict, Kaikki/Wiktextract, Web Speech API, PDF.js + Nuxt, backend/ORM, PostgreSQL.
- [x] Dictionary sample words tested on real data (FreeDict eng-rus 2026.12.07, Kaikki English, Dec 2026).
- [x] Documentation set and ADRs 0001–0010 created.
- [x] Owner approval of docs and decisions D1–D10.
- [x] Five independent reviews (product consistency, architecture, database & business logic, learning engine/FSRS,
      testing & edge cases): ~150 findings; all Critical and Major findings resolved in the documents (see Review record).

## Decisions D1–D10 (accepted 2026-12-11: recommended options)

The owner accepted every recommended option; the [Dn] rules in `BUSINESS_RULES.md` are now in force.

| Id | Question | Accepted | Alternative(s) | Where |
|---|---|---|---|---|
| D1 | New-card limits. Plain "New first" lets a batch of new words push due reviews out for days. | Max 50 % New when due cards exist + max 20 new cards per day (setting) | Plain New → Due → Other as written in the kickoff | BR-SEL-04 |
| D2 | Grading of near-target answers: (a) a different valid English word for the shown Russian (`count` for `считать`); (b) an inflected form (`considered` for `consider`). | (a) ask once more for the target word, rate by the second answer (Hard if right); (b) accept as correct, Good | (a) accept as Good per "any valid translation"; accept as Hard. (b) rate Hard | BR-EVAL-03/11, BR-FSRS-03 |
| D3 | "Well learned" definition and population | RU→EN card reviewed, stability ≥ 21 d, recall probability ≥ 80 %; percentage over practisable words (suspended / needs-translation shown separately) | Both directions must qualify; % over all words incl. suspended | BR-STAT-01/02 |
| D4 | FSRS state per word or per direction | Per direction (two cards per word), one word at most once per session | One state per word (simpler, but mixes recognition and active recall) | ADR-0006 |
| D5 | Nuxt 4 instead of the proposed Nuxt 3 (Nuxt 3 end of life 2026-07-31) | Nuxt 4, SPA mode | Plain Vue 3 + Vite (also fine) | ADR-0002 |
| D6 | Interface language | English labels, Russian content | Russian UI | UI_SPEC |
| D7 | Import Russian word forms and verb aspect pairs (Kaikki Russian) so `окрестности`, `рассмотреть` are accepted | Yes (forms and aspect links only) | Exact + typo matching only for Russian | BR-EVAL-05 |
| D8 | Retry round exit: the kickoff says repeat until correct; a word you can't recall would block completion | After 3 failed retries the card is shown and finished as "failed" | Repeat until correct (only exit: end session) | BR-SES-06 |
| D9 | "Accept my answer" button to overrule a wrong automatic verdict (rolls back the FSRS rating) | Yes | No override (errors can only be fixed by editing translations later) | BR-EVAL-10 |
| D10 | GitHub Actions CI (free minutes, but a cloud service) | Yes, lint + unit + integration on push | Local `pnpm verify` only | IMPLEMENTATION_PLAN Phase 1 |

## Phase 1 progress

Verified in the development container (Node 26.15.0, pnpm 12.29.0, PostgreSQL 18 in Docker, Chromium):

- [x] pnpm workspace (`apps/web`, `apps/server`, `packages/{core,contracts,db,dictionary-import}`), TS strict, ESLint,
      Prettier, `.nvmrc`.
- [x] Docker Compose: `postgres` (127.0.0.1:5432, volume) and `postgres-test` (127.0.0.1:5433, tmpfs).
- [x] Drizzle: migrator on server start with advisory lock; migrations `0000_extensions` (`pg_trgm`), `0001_app_settings`.
- [x] Fastify: Zod type provider, problem+json errors (400/404/415/500), Host allow-list + Origin check + JSON-only
      bodies, `/api/health`, Clock provider, test-only `/api/test/clock` and `/api/test/reset`, `GET/PUT /api/settings`
      with defaults merge (unknown keys dropped, invalid fields reset to defaults).
- [x] Nuxt 4 SPA: Tailwind 4, layout and navigation, placeholder pages, theme (System/Light/Dark, localStorage mirror,
      no flash, saved to the server), typed `useApi`, dev proxy; `nuxi generate` build served by Fastify with SPA fallback.
- [x] Tests: 8 unit (coverage gate 90/90/85/90, separately for `core`), 41 integration (health incl. DB down → 503,
      error shapes 400/404/413/415/500, security hook incl. Origin `null`, IPv6 loopback, dev port refused in production,
      SPA fallback vs `/api` 404, settings incl. merge of an old stored row, test endpoints absent outside test),
      3 Playwright smoke tests in Chromium (all routes, deep-link reload in the production build, theme persistence and
      no-flash boot script; the no-flash test was checked to fail when the boot script is removed).
- [x] `pnpm dev`, `pnpm build && pnpm start`, `pnpm verify` run successfully; README setup for Windows.
- [x] GitHub Actions CI (D10): format check, lint, typecheck, unit + coverage, integration with a Postgres service.
- [x] Speech spike page `/dev/speech` (on-device/cloud availability for en-US and ru-RU, recognition with up to 5
      alternatives, voices list, speak test, "Copy report").
- [x] CI run on GitHub: green (owner, 2026-12-12).
- [ ] Not verified: Playwright in Edge (`pnpm test:e2e:edge`). Low priority: the owner uses Chrome only.
- [x] Speech spike results from the owner's Chrome and Edge (section below).

## Phase 2a progress

Verified in the development container (Node 26.15.0, PostgreSQL 18) with fixtures and with the full Kaikki dump:

- [x] `core/normalize`: `normalizeKey`, `compactKey`, `normalizeAnswer` (homoglyphs, numbers), contractions, leading
      `to`/article rule (BR-NORM-01..06); `core/translations`: `expandTranslation` (BR-TRANS-01/02);
      `core/lookup`: query preparation, possessives, phrase-lemma candidates (cap 64), proper-noun ranking, user-word
      keys (BR-DICT-02..04). 115 unit tests; core coverage ≥ 97 % lines.
- [x] Migration `0002_dictionary`: `dictionary_source`, `dictionary_entry`, `dictionary_sense`, `dictionary_translation`,
      `dictionary_form` (`dictionary_lexicon` moves to Phase 2b, where it is filled).
- [x] Streaming importer `pnpm dict:import --kaikki-en <file|url|default> [--refresh]` (gzip detected, COPY into a
      build schema, keys/indexes recreated from the catalog, swap with `SET SCHEMA`, advisory lock).
- [x] API: `GET /api/dictionary/lookup`, `/suggest`, `/sources`; `/api/health` reports `dictionary.imported`.
- [x] About page lists sources with licence and attribution; developer page `/dev/lookup`.
- [x] Integration tests (34 new): importer on a hand-written fixture (form-of, alt-of, misspelling, abbreviation,
      multi-POS, multi-sense, translation labels, other language, affix, invalid JSON, rebuild keeps personal tables,
      failed import keeps the old dictionary), lookup (exact, compact, lemma, variant, misspelling, phrase lemma,
      possessive, proper-noun ranking, not found + suggestions, too long → 422, empty → 400, not imported → 503).
- [x] Golden output `pnpm verify:dictionary` (`apps/server/golden/dictionary-lookup.txt`) for consider, surroundings,
      claim (noun + verb), struggle, overwhelming (adj + form of overwhelm), considered (adj + lemma), claims,
      colour → color, give up, gave up → give up, look forward to, take into account, by the way, recieve → receive,
      March. Approved by the owner on 2026-12-12 (remaining oddities such as насыщенность for "hue" come from Wiktionary).
- [x] Full import measured (Kaikki English of 2026-10-30, 0.53 GB gzip / 1,499,161 lines): **83–98 s** (6 runs),
      834,176 entries, 1,122,979 senses, 140,447 Russian translations, 632,752 form links, **740 MB** in PostgreSQL
      (below the ~2 GB threshold, so no filter fallback is needed). Lookup on the full data (20 sample queries ×3,
      container): p50 3 ms, p95 6 ms. Suggest: 1–5 ms for 4+ characters, 40–70 ms for 1–2 characters.
      To be re-measured on the owner's machine in Phase 2b.

## Phase 2b progress

Verified in the development container (Node 26.15.0, PostgreSQL 18, 4 CPUs) with fixtures and with the full data:

- [x] FreeDict eng-rus TEI importer: reads the release `.src.tar.xz` directly (WebAssembly xz decoder `xz-decompress`,
      built-in tar reader) or a plain `.tei`; `--freedict default` picks the newest release and checks its SHA-512.
- [x] Merge into Kaikki senses by translation-table label → definition words → translation-only sense; translations
      Kaikki already has for the headword are skipped (parentheses ignored); FreeDict-only headwords become entries.
      Full data: 64,379 FreeDict entries → **4,903 translations added**, 51 new senses, 126 new headwords
      (e.g. claim: пра́во, притязание, тре́бование; march: похо́д, шествовать). Golden file marks them `[FD]`.
- [x] Phase 2b task from the owner's review: a translation label that matches no definition becomes a translation-only
      sense with the label (`color`: колори́т under "(interest, especially in a selective area)", no longer on the
      coat-of-arms sense). `color` added to the golden samples.
- [x] Kaikki Russian: 895,540 Russian form links (inflections incl. participles with their tags) and **11,776 aspect
      pairs** (рассмотреть ↔ рассматривать); old-orthography and multi-word cells and derived words are skipped.
- [x] Migration `0003_dictionary_lexicon`; lexicons: **758,178 English, 948,336 Russian** words (rules in DATABASE.md).
- [x] Full import (`pnpm dict:import:all`, all three sources): **184–204 s** (5 runs), **1,158–1,167 MB** in PostgreSQL
      (entry 237 MB, sense 288 MB, translation 30 MB, form 402 MB, lexicon 156 MB) — below ~2 GB, no filter needed.
- [x] `pnpm bench:lookup` (200 fixed queries × 3 rounds, `apps/server/bench/lookup-queries.txt`), container:
      **p50 2.7–3.2 ms, p95 4.3–5.1 ms**, max 15–19 ms (4 runs) (slowest: not-found words with trigram suggestions).
- [x] Tests: 19 new unit tests (TEI parsing with stress marks, parentheses, missing POS, entities; tar.xz reading; merge
      rules; Russian forms: cases, aspect pair, form-of, old orthography, lexicon flag) and 9 new integration tests
      (full pipeline on fixtures: sources, merge and dedup, new headwords, Russian links, lexicon filtering, no leftovers, broken FreeDict archive).
- [x] Owner's machine (2026-12-12): `pnpm dict:import:all` completed, `pnpm bench:lookup` OK (slowest query 15.2 ms).
- [x] Golden file with `[FD]` marks and `color` approved by the owner (2026-12-12).

## Phase 3 progress

Verified in the development container (Node 26.15.0, PostgreSQL 18, Chromium):

- [x] Migrations `0004_vocabulary` (user_word, practice_translation, reading_session, word_occurrence, card, review_log)
      and `0005_vocabulary_constraints` (deferrable ordinal constraint, composite occurrence → reading-session FK with
      `ON DELETE SET NULL (reading_session_id)`). `review_log.attempt_id` gets its FK with the attempt table (Phase 5).
- [x] `core/scheduling`: ts-fsrs 6.0.1 adapter (`createScheduler`, `newCard`, `forgetCard`, `retrievability`,
      `learningState`; FSRS-6, no steps, fuzz off in tests). `core/vocabulary`: word/translation text rules, snapshot
      (BR-VOC-04), lifecycle, in-memory list search/filter/sort.
- [x] API `/api/words`: list (search EN/RU, lifecycle, learning, PDF fingerprint, 4 sorts, paging), add-or-reuse with
      snapshot, two New cards and optional occurrence, detail, occurrences page, PATCH (text, suspend/re-activate), reset,
      delete, translations (add, (de)activate, edit/delete own, reorder). Lookup now reports `userWord` (BR-DICT-04).
- [x] Screens: Vocabulary list with search, filters, sort, Load more; Add-word dialog (autocomplete, compact preview
      with headword switch and POS checkboxes, own translation, "Already in your vocabulary", Re-activate for suspended
      words); Word detail (spelling edit, status, Suspend/Re-activate, Reset and Delete with confirmation, translation
      editor, learning table per direction, contexts, dictionary view).
- [x] Tests: unit 165 (core coverage ≥ 95 % lines; new: scheduling, snapshot, list; 8 component tests for the word list
      and translation editor), integration 113 (29 new: snapshot scope and POS, exact headword only, needs translation,
      sequential and concurrent duplicates, raw unique constraint, suspended re-add, occurrences incl. UTF-16 offsets,
      suspend keeps FSRS, reset log, rename collision, cascade delete, translations, list, well-learned, lookup
      userWord), e2e 5 (new: manual add → list → detail → edit translations → suspend → delete; word not in dictionary).
- Deferred as planned: attempts/mistakes (`stats`, `mistakes`, `/attempts`, `sessionId`/`failedOnly` filters) and
  BR-VOC-12 active-session effects → Phase 5; reading-session endpoints, `POST /api/words/:id/occurrences` and the
  "From current PDF" toggle → Phase 4 (done).

## Phase 4 progress

Verified in the development container (Node 26.15.0, PostgreSQL 18, Chromium, pdfjs-dist 6.5.438):

- [x] API: `POST/GET /api/reading-sessions` (metadata only; `wordsInDocument`), `POST /api/words/:id/occurrences`
      (idempotent, page number checked against the session's page count).
- [x] Reader screen: open (button or drop), password prompt, "Can't open this file", lazy pages (canvas + PDF.js text
      layer only near the viewport; far pages release canvas and page resources), page input, zoom − / + / fit width
      (default from settings), "no text on this page" notice, no-text banner (first 5 pages), counter, "Practice this
      PDF" link (Practice is Phase 6), Close PDF / Open another; the open PDF stays in memory across screens; after a
      reload "Reopen book.pdf to continue reading" (`sessionStorage`).
- [x] Page text map (`apps/web/app/utils/reader/text-map.ts`): item positions → clean text, end-of-line hyphen join
      with selection extension (BR-OCC-06), soft hyphens, ligatures, zero-width characters, paragraphs from vertical
      gaps, header/footer lines (page numbers, lines repeated on neighbouring pages) kept out of sentences (BR-OCC-05).
      Sentence (`sentence.ts`): `Intl.Segmenter` + abbreviations/initials, 300-character cut around the selection,
      NFC offsets in UTF-16 (BR-NORM-08); cross-page selections cut to the start page (BR-OCC-07); client pre-checks
      (BR-DICT-02).
- [x] Translation popup: compact (headword switch, IPA, play, ≤ 3 POS lines × 3 translations, "(from …)", status chip),
      expanded (POS checkboxes, senses, tags, ≤ 2 examples), not found (suggestions + own translation), add result
      ("Added ✓" / "Already in vocabulary — occurrence saved" / "… this spot was saved before"), Re-activate for
      suspended words; keys A / E / P / Esc; click outside closes.
- [x] Vocabulary: "From current PDF" toggle (and `/vocabulary?pdf=current` from the Reader counter).
- [x] Fixtures: `tools/fixtures/pdf-fixtures.ts` (pdf-lib; `pnpm fixtures:pdf`; generated by the e2e setup, not
      committed): simple, two columns, hyphenation, ligatures + soft hyphens, header/footer + page numbers, rotated page,
      scanned cover + text, scanned only, password (RC4, hand-written), corrupted, 500 pages.
- [x] Tests: unit 193 (28 for text map / sentence / pre-checks), integration 119 (6 new: sessions, occurrences
      endpoint, page-count check), e2e 15 (10 new: one per fixture, add new → add existing, drag multi-word, phrase
      lemma, too long, not in dictionary, reload keeps the current PDF, From current PDF, no PDF bytes in requests).
- [x] Popup latency on the full dictionary (container, production build, 69 double-clicks): **p50 16 ms, p95 26 ms,
      max 31 ms** from mouseup to rendered popup (target < 300 ms).
- [ ] Owner's manual check in Chrome with his own PDFs.

## Pending

Phases 4–8 as in `IMPLEMENTATION_PLAN.md`.

## Known issues / risks

- Web Speech recognition sends audio to Google (Chrome) / Microsoft (Edge) unless on-device recognition is available;
  Russian on-device availability unconfirmed; Edge cloud recognition had outages in 2026 (spike in Phase 1).
- Wiktionary translation gaps (e.g. `consider` lacks думать/полагать) — mitigated by editable translations and D9.
- Full import measured in Phase 2b (container); the owner's machine is still to be measured.
- Wiktionary data noise visible in lookups: some form links from `forms`/`alt_of` are odd (`better` → also
  `well`/`we'll`, `teh` → also `sarcastic`, `lay` → `lig`); some translation labels match the wrong definition
  (`color`: coat-of-arms sense gets колорит). Harmless for lookup (extra groups after the right one); a data-quality
  pass can follow in Phase 2b.
- Done in Phase 2b: a translation whose label matches no definition is now a translation-only sense with its label
  (`color`: колорит). Only translations without any label stay where Wiktextract put them.
- FreeDict (WikDict) repeats a headword's general translation under unrelated senses (`color` → цвет under
  "become red"); the merge skips translations Kaikki already has for the headword, which removes this noise but also
  means a FreeDict translation is never repeated under a second sense. Near-duplicates in another grammatical form
  remain (`притяза́ния` from Kaikki and `притязание` from FreeDict).
- Kaikki attaches Russian translations to short sense labels, not to senses; the importer matches labels to
  definitions by shared words. Unmatched labels become translation-only senses (shown with the label as a hint).
- ts-fsrs 6.0 (Oct 2026) is a new major version; FSRS-7 is its default, we pin FSRS-6.
- Reading the same PDF from generators with constant document ids may merge "current PDF" words (documented limitation).

## Speech spike results (owner's Windows machine, Chrome 159 and Edge 159, 2026-12-12)

| Check | Chrome 159 | Edge 159 |
|---|---|---|
| `SpeechRecognition` unprefixed, `available()` API | yes | yes |
| Cloud recognition en-US / ru-RU | available / available, works | available / available, works |
| On-device en-US / ru-RU | downloadable / downloadable | downloadable / **unavailable** |
| On-device recording without installed model | hangs (no `end` event); page now has a watchdog | same |
| Alternatives (maxAlternatives 5) | en: 1; ru: 3 (only the first has confidence > 0) | always 1, confidence always 1 |
| Spoken "one two three" / «один два три» | `1 2 3` / `раз два три` | `123.` / `Раз 23.` |
| Local voices | English only (Microsoft David, Mark, Zira) | same |
| Russian voices | Google русский (online) | Microsoft Светлана / Дмитрий Online (Natural) |

Consequences (no rule changes needed so far):
- Cloud mode works in both browsers and is the practical default. Audio goes to Google/Microsoft (already documented).
- On-device mode must check `available()` first and offer `install()`; recognition with a model that is not installed
  must have a timeout (Phase 6 speech adapter). `install()` for ru-RU in Chrome did not finish after 15 minutes → on-device
  is an optional, best-effort mode; cloud recognition is the default.
- The owner uses **Chrome only**; Edge is best-effort (not a release blocker).
- Alternatives and confidence are unreliable (Edge: one alternative, confidence 1) → evaluation uses the confirmed
  transcript only, as BR-EVAL already specifies; alternatives are just extra suggestions in Chrome.
- Recognizers write numbers as digits, Edge merges spoken digits (`123.`), adds punctuation and capitals: covered by
  BR-NORM-03/04 for single numbers; merged digit strings are a known limitation (rare in vocabulary answers).
- Russian speech synthesis is online-only on this machine; English has local voices. Installing the Russian speech pack
  in Windows (Settings → Time & language → Speech) should add a local Russian voice (optional).

## Decisions log

| Date | Decision | Type |
|---|---|---|
| 2026-12-11 | Vocabulary phase before PDF Reader; Phases 2 and 5 split; settings API in Phase 1; speech spike in Phase 1 | Plan order (explained in plan) |
| 2026-12-11 | Default session size 20 kept | As specified |
| 2026-12-11 | Retry-round attempts never update FSRS; one FSRS review per card per local day | Implements spec rule; extended to same-day sessions (ADR-0005) |
| 2026-12-11 | No FSRS learning steps: the app's retry round replaces them; first intervals 1/2/3 days for Again/Hard/Good | Product-visible scheduling detail (ADR-0005) |
| 2026-12-11 | Pronunciation via browser speech synthesis only; Wiktionary audio not used in MVP | Scope control |
| 2026-12-11 | Dictionary data never committed to Git; importer downloads and rebuilds it | Licensing/size (ADR-0004) |
| 2026-12-11 | "Reading font size" = PDF zoom (PDFs have no reflowable font size) | Interpretation |
| 2026-12-11 | Extras kept as low-cost minor improvements: Reset progress, word text edit, translation reorder, interleaving new cards, due-today badge, auto-listen | Minor improvements |
| 2026-12-11 | Owner approved the documentation and D1–D10 (recommended options) | Approval |
| 2026-12-11 | Node 26 LTS instead of 24 (newest LTS, fresh machine; all dependencies support it) | Minor (runtime version) |
| 2026-12-11 | Session summary counts frozen at session end (exception to "no stored derived data") | Data integrity |
| 2026-12-11 | TypeScript 6.0.3 instead of 7.0 (typescript-eslint 8.75 supports TS < 6.1; TS 7 is the native port) | Minor (tooling version) |
| 2026-12-11 | pnpm `minimumReleaseAge: 1440` (packages must be at least one day old); fastify 5.12.8, vue-router 5.6.1, @playwright/test 1.65.2 pinned one release back for that reason | Supply-chain safety |
| 2026-12-11 | Integration tests reset tables with `TRUNCATE` between tests instead of a transaction per test (simpler with Fastify's pooled connections; revisit if tests slow down) | Minor (test infrastructure) |
| 2026-12-11 | Server mode without `NODE_ENV`: `pnpm dev` (TypeScript source) = development, `pnpm start` (compiled) = production; no env vars in package scripts so they work in Windows shells | Minor (tooling) |
| 2026-12-11 | E2E projects: `chrome` (installed Google Chrome) always, `edge` selected by `pnpm test:e2e:edge`; `PW_CHROMIUM_EXECUTABLE` switches to a pre-installed Chromium (containers) | Minor (tooling) |
| 2026-12-12 | Chrome is the only supported browser; Edge best-effort. Cloud speech recognition is the default, on-device optional (owner) | Owner decision |
| 2026-12-11 | `GET /api/health` returns 503 with `status: "error"` when the database is unreachable; new error code `PAYLOAD_TOO_LARGE` (413) | Minor (API detail, API_SPEC updated) |
| 2026-12-12 | Dictionary ids are plain `bigint` keys assigned by the importer (no identity) so child rows are streamed without round-trips | Minor (DATABASE updated) |
| 2026-12-12 | Staging + swap implemented as a `dict_build` schema swapped with `ALTER TABLE … SET SCHEMA`; keys and indexes copied from the migrated tables by name | Minor (ARCHITECTURE §6 updated) |
| 2026-12-12 | Importer reads gzip directly; `--kaikki-en default` downloads the 0.5 GB `.jsonl.gz` instead of the 3.4 GB `.jsonl` | Minor |
| 2026-12-12 | Lookup takes optional `sentenceStart` (BR-DICT-03 proper-noun ranking needs it); senses have `hint` for translation-only senses; entries have `tags` | Minor (API_SPEC updated) |
| 2026-12-12 | Spelling-variant links pointing from a better-covered headword to a worse one are dropped at import (`color` → `colour`, `claim` → `cleam`) | Minor (data quality) |
| 2026-12-12 | Latin-script qualifiers in Russian translation cells are cut (`сдать pf trans.` → `сдать`) | Minor (data quality) |
| 2026-12-12 | `userWord` in the lookup response stays `null` until the vocabulary table exists (Phase 3); the compact keys for it are already computed | Plan detail |
| 2026-12-12 | `dictionary_lexicon` table created in Phase 2b together with its data | Plan detail |
| 2026-12-12 | Unmatched translation labels always become translation-only senses (owner's review of the golden file) | Owner request |
| 2026-12-12 | FreeDict merge dedups per headword (all parts of speech), not per sense, to drop WikDict's repeated general translations | Minor (data quality; DATABASE/ARCHITECTURE updated) |
| 2026-12-12 | FreeDict TEI read with a small tag tokenizer instead of a general streaming XML parser; `.tar.xz` read in-process with `xz-decompress` (MIT, no dependencies, WebAssembly) | Minor (dependency choice) |
| 2026-12-12 | Lexicons hold single words only; an English headword qualifies if one of its entries has a non-excluded sense, its forms only if it qualifies; the Russian lexicon has no tag exclusions (as BR-EVAL-07 says) | Interpretation of BR-EVAL-07 (DATABASE updated) |
| 2026-12-12 | FreeDict entries whose headword Kaikki has under another part of speech are skipped (WikDict POS errors such as `distant` as a noun) | Minor (data quality) |
| 2026-12-12 | Russian forms: participles kept with their tags (BR-EVAL-03 filters them at evaluation); old orthography, multi-word cells and derived words (diminutives, comparatives) skipped | Minor |
| 2026-12-12 | `pnpm dict:import:all` runs all three default sources; `--kaikki-en` stays required for single-source runs | Minor (tooling) |
| 2026-12-12 | Both cards are inserted with `newCard()` values in one statement (the fields do not depend on the id; the id is the fuzz seed at review time); BR-FSRS-05 wording updated | Minor (implementation order) |
| 2026-12-12 | Occurrence offsets are UTF-16 code units of the NFC sentence; the DB checks only `start < end`, the API checks the upper bound | Minor (DATABASE, BR-NORM-08 updated) |
| 2026-12-12 | `dictionarySelection.headword` must have the compact key of the saved `text` (400 otherwise); `pos: []` copies no translations | Minor (API_SPEC updated) |
| 2026-12-12 | List `nextDueAt` = earliest due date of reviewed cards (null while New); search by compact key too; preview = first 3 active translations | Interpretation (API_SPEC updated) |
| 2026-12-12 | Translation mutations, PATCH word and reset return the updated `WordDetail` | Minor (API_SPEC updated) |
| 2026-12-12 | Component tests: Vitest project `web` (happy-dom, @vue/test-utils, @vitejs/plugin-vue) run with `pnpm test:unit` | Minor (tooling) |
| 2026-12-12 | E2E global setup imports the fixture dictionary into the test database | Minor (tooling) |
| 2026-12-12 | Reader text map and sentence code live in `apps/web/app/utils/reader` (pure TS, unit-tested in the `web` project), not in `packages/core`, because the import rule is `web → contracts` only | Minor (placement) |
| 2026-12-12 | Reopening the current PDF (same fingerprint, page count and file name) keeps its reading session instead of creating a new one, so "current PDF" stays the same after a reload | Interpretation of BR-OCC-03 |
| 2026-12-12 | "Current PDF" words match by fingerprint only (as in Phase 3); the page count is compared only when a reading session is reused. BR-OCC-04's page-count remark stays a known limitation | Interpretation of BR-OCC-04 |
| 2026-12-12 | A line-end hyphen before a lower-case letter is always joined (`well-` / `known` → `wellknown`; same compact key as `well-known`, so lookup and duplicates still work) | Minor (BR-OCC-06 detail) |
| 2026-12-12 | Header/footer lines stay selectable but form their own paragraphs, so they never enter a context sentence | Minor (BR-OCC-05 detail) |
| 2026-12-12 | The reading session also stores the file size (API_SPEC, DATABASE); ADR-0008 lists only fingerprint, name, page count | Doc clarification |
| 2026-12-12 | Page number input jumps on Enter only (blur restores the current page) | Minor (UI) |

## Phase 4 review (2026-12-12)

Independent sub-agent review: 0 Critical, 5 Major, 10 Minor. Fixed: opening another file or Close PDF during the
reading-session request could leave the wrong session current (generation guard on every await); PDF.js tasks leaked on
the password path; a selection that only touched a hyphen-joined word grew into it; a slow "+ Add" could show its
result on a newer selection, and `A` could add twice; NFC offsets with a combining mark at the selection edge; long
selections in the 300-character cut; `selectedText` cut like the sentence at a paragraph end; header/footer bands for
page boxes not starting at 0; page number not checked against the page count (400); unhandled errors after opening;
PdfPage render handles; page resources freed off-screen; `restore()` retried after network errors. Latency measured on
the full dictionary (above). Kept and logged: session reuse on reopen, fingerprint-only matching.

## Phase 2a review (2026-12-12)

Independent sub-agent review: 2 Major, 8 Minor findings. Fixed: a failing COPY could hang the import while holding the
lock (writers now close with `allSettled`, abort is idempotent, cleanup has a lock timeout; NUL characters and lone
surrogates are cleaned; new COPY tests); placeholder-only translations (`something`, `что-либо`) expanded to nothing;
`´` as apostrophe; possessive placeholders (`sb's`) and possessive `'s` expanded as "is"; lemma groups showed proper
nouns (`better` → Good); compact-only matches ranked first (`students` → Student's); form links to non-headwords or to
longer phrases (`gray` → gray out) dropped; very long `q` returned 400 instead of 422; reused downloads changed the
stored version. Kept as documented: `formTags` is the union over the lemma's parts of speech.

## Phase 3 review (2026-12-12)

Independent sub-agent review: 0 Critical, 2 Major, 10 Minor. Fixed: occurrence offsets in UTF-16 vs `char_length` in
the DB check (astral characters gave 500; NFC applied after validation) → one unit, validated after NFC, test added;
docs updated (API_SPEC, DATABASE, BUSINESS_RULES wording, this file); BR-FSRS-05 deviation recorded; reuse of a word
deleted concurrently → 409 instead of 500; dictionary selection must match the saved word; stale lookup responses in the
Add dialog; Re-activate offered for suspended words (BR-VOC-02); prompt marker follows BR-PROMPT-01 (first part of
speech); translation editor keeps the typed text on errors and the checkbox follows the server state; delete errors
shown in the dialog; search `maxlength`; "More contexts" error handling.

## Phase 2b review (2026-12-12)

Independent sub-agent review: 1 Major, 6 Minor findings, all fixed: English lexicon took forms of non-qualifying lemmas
(`cleams` from obsolete `cleam`, 77k words); the Russian lexicon filtered by tags although BR-EVAL-07 does not; FreeDict
POS errors created extra entries (`distant` noun); duplicate translations inside FreeDict-only entries; the tar reader
did not close its input on early exit; `bench:lookup --rounds` without a number reported success; no failure test for a
broken FreeDict archive (added: import fails, old dictionary and lock state intact).

## Phase 1 review (2026-12-11)

Independent sub-agent review: 5 Major, 10 Minor findings, all fixed: packages built on install/dev/test (fresh clone),
`.gitattributes` with LF (Prettier on Windows), `docker compose up --wait`, serialized theme writes, framework 4xx errors
kept as 4xx (413 `PAYLOAD_TOO_LARGE` added to API_SPEC), dev port trusted only in development, health 503 when the
database is down, `UNSUPPORTED_MEDIA_TYPE` added to API_SPEC, core-only coverage gate, Playwright uses installed Chrome,
real no-flash test, web dev server reads the root `.env` ports, pool error handler, more security tests, CI builds the app.

## Review record (2026-12-11)

| Review | Main findings fixed |
|---|---|
| Product consistency | Pending decisions no longer implemented by default; retry exit, well-learned population, grading of forms/alternatives, CI added as decisions; current-PDF rule unified; fewer keypresses per card |
| Architecture | Evaluation facts contract (no large tables in memory); translation snapshot selection in API; DNS-rebinding/Host defence and DB port binding; dictionary rebuild via staging swap; prod build (`nuxi generate` + SPA fallback); idempotency check order; async scheduler factory; preview endpoint |
| Database & business logic | Retry queue as `retry_seq` with uniqueness; derived current item; composite FKs; one main attempt per item; NOT NULL/CHECKs; frozen summaries; reset logged as Manual rating |
| Learning engine / FSRS | `schedule_status` column; one review per card per day; New ≠ Due; R threshold 0.80; spelling variants, aspect pairs, translation parsing, per-word real-word guard with filtered lexicons; article rule; override (D9) |
| Testing & edge cases | Test clock; fuzz off in tests; mid-session word changes → skipped; numbers, contractions, homoglyphs; PDF fixture set; per-phase deliverables/regressions; measurable acceptance (bench, axe, golden output) |
