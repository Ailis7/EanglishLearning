# Implementation status

_Last updated: 2026-12-11_

## Current phase

**Phase 0 — Product discovery and documentation.** Documentation drafted and reviewed; **awaiting owner approval**.
No application code has been written.

## Completed

- [x] Repository inspected: empty repository (no code, config or conventions to preserve).
- [x] Requirements analysed (gaps, ambiguities, risks → see Open decisions and `docs/research/RESEARCH_NOTES.md` §6).
- [x] Research: FSRS libraries, FreeDict, Kaikki/Wiktextract, Web Speech API, PDF.js + Nuxt, backend/ORM, PostgreSQL.
- [x] Dictionary sample words tested on real data (FreeDict eng-rus 2026.12.07, Kaikki English, Dec 2026).
- [x] Documentation set and ADRs 0001–0010 created.
- [x] Independent reviews: product consistency, architecture, database & business logic, learning engine/FSRS, testing & edge cases.

## Open decisions (need owner approval)

| Id | Question | Recommendation | Where |
|---|---|---|---|
| D1 | Cap new cards when due cards exist? Plain "New first" can starve due reviews after adding many words. | Cap New at 50 % of the session when due cards exist; unused slots go back to New | BR-SEL-03 |
| D2 | RU→EN: accept a *different* English word that is a valid translation of the shown Russian (prompt `считать`, answer `count`)? | Accept as "alternative", no retry, FSRS **Hard**, show the target word | BR-EVAL-03, BR-FSRS-03 |
| D3 | Which card defines "well learned"? | The RU→EN card (active recall is the product goal) | BR-STAT-02, ADR-0006 |
| D4 | FSRS state per word or per direction? | Per direction (two cards per word), one word at most once per session | ADR-0006 |
| D5 | Use **Nuxt 4** instead of the proposed Nuxt 3 (Nuxt 3 is end-of-life since 2026-07-31) | Nuxt 4, SPA mode | ADR-0002 |
| D6 | Interface language | English UI labels (Russian content); switchable later | UI_SPEC |
| D7 | Import Russian word forms (Kaikki Russian) so inflected Russian answers are accepted | Yes, forms only (no Russian definitions) | BR-EVAL-05, ADR-0004 |

## Pending (after approval)

Phases 1–8 as in `IMPLEMENTATION_PLAN.md`. Next: Phase 1 — Foundation and infrastructure.

## Known issues / risks

- Web Speech recognition sends audio to Google (Chrome) / Microsoft (Edge) unless on-device recognition is available;
  Russian on-device availability unconfirmed; Edge cloud recognition had outages in 2026.
- Wiktionary translation gaps (e.g. `consider` lacks думать/полагать) — mitigated by editable translations.
- Kaikki English dump is 3.4 GB; DB size after filtered import must be measured in Phase 2.
- pdfjs-dist 6.x requires Chrome/Edge 147+.
- ts-fsrs 6.0 (Oct 2026) is a fresh major release with a new API; FSRS-7 is its default, we pin FSRS-6.

## To verify on the owner's machine (Phase 6)

1. `SpeechRecognition.available({langs:['ru-RU'], processLocally:true})` result in Chrome.
2. English and Russian voices returned by `speechSynthesis.getVoices()`.
3. Real number of alternatives returned by recognition.

## Decisions log

| Date | Decision | Type |
|---|---|---|
| 2026-12-11 | Vocabulary phase moved before PDF Reader (add-from-PDF depends on it) | Minor (plan order) |
| 2026-12-11 | Default session size 20 kept | As specified |
| 2026-12-11 | Retry-round attempts never update FSRS; one review per card per session | Implements spec rule (ADR-0005) |
| 2026-12-11 | No learning/relearning steps in FSRS (app retry round replaces them) | Implementation detail (ADR-0005) |
| 2026-12-11 | Pronunciation via browser speech synthesis only; Wiktionary audio files not used in MVP | Minor (scope control) |
| 2026-12-11 | Dictionary data never committed to Git; importer downloads it | Licensing/size (ADR-0004) |
