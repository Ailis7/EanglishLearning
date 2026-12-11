# Implementation status

_Last updated: 2026-12-11_

## Current phase

**Phase 0 — Product discovery and documentation: approved by the owner on 2026-12-11.** All recommended options for
D1–D10 accepted. Next: Phase 1 (waiting for the development machine: Node 26 LTS, pnpm, Docker, Git).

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

## Pending (after approval)

Phases 1–8 as in `IMPLEMENTATION_PLAN.md`. Next: Phase 1 — Foundation, settings API, speech spike.

## Known issues / risks

- Web Speech recognition sends audio to Google (Chrome) / Microsoft (Edge) unless on-device recognition is available;
  Russian on-device availability unconfirmed; Edge cloud recognition had outages in 2026 (spike in Phase 1).
- Wiktionary translation gaps (e.g. `consider` lacks думать/полагать) — mitigated by editable translations and D9.
- Kaikki English dump is 3.4 GB; DB size and import time to be measured in Phase 2b.
- ts-fsrs 6.0 (Oct 2026) is a new major version; FSRS-7 is its default, we pin FSRS-6.
- Reading the same PDF from generators with constant document ids may merge "current PDF" words (documented limitation).

## To verify on the owner's machine (Phase 1 spike)

1. `SpeechRecognition.available({langs:['ru-RU'], processLocally:true})` and en-US in Chrome and Edge.
2. English and Russian voices returned by `speechSynthesis.getVoices()`.
3. Real number of recognition alternatives.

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

## Review record (2026-12-11)

| Review | Main findings fixed |
|---|---|
| Product consistency | Pending decisions no longer implemented by default; retry exit, well-learned population, grading of forms/alternatives, CI added as decisions; current-PDF rule unified; fewer keypresses per card |
| Architecture | Evaluation facts contract (no large tables in memory); translation snapshot selection in API; DNS-rebinding/Host defence and DB port binding; dictionary rebuild via staging swap; prod build (`nuxi generate` + SPA fallback); idempotency check order; async scheduler factory; preview endpoint |
| Database & business logic | Retry queue as `retry_seq` with uniqueness; derived current item; composite FKs; one main attempt per item; NOT NULL/CHECKs; frozen summaries; reset logged as Manual rating |
| Learning engine / FSRS | `schedule_status` column; one review per card per day; New ≠ Due; R threshold 0.80; spelling variants, aspect pairs, translation parsing, per-word real-word guard with filtered lexicons; article rule; override (D9) |
| Testing & edge cases | Test clock; fuzz off in tests; mid-session word changes → skipped; numbers, contractions, homoglyphs; PDF fixture set; per-phase deliverables/regressions; measurable acceptance (bench, axe, golden output) |
