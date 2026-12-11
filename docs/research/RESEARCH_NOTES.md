# Research notes (discovery, 2026-12-11)

Primary sources only; versions from the npm registry and official download servers on 2026-12-11.

## 1. Dictionary sources

### FreeDict eng-rus
- Two very different datasets carry this name:
  - **0.3.1 (hand-made, GPL-2+)**: 1,693 headwords ("Database status: too small"). Shipped by Ubuntu `dict-freedict-eng-rus`
    2022.04.21. Missing `surroundings`, `claim`, `overwhelming`, `give up`. **Not usable.**
  - **2026.12.07 (current, https://download.freedict.org/dictionaries/eng-rus/2026.12.07/)**: "English-Русский FreeDict+WikDict
    dictionary", **64,670 headwords**, generated automatically by WikDict from Wiktionary via DBnary.
    Licence **CC BY-SA 4.0**; copyright Wiktionary contributors and Karl Bartel (WikDict). Formats: TEI source (34 MB XML),
    dictd, StarDict, slob. Updated roughly monthly.
- TEI structure: `entry/form/orth` (headword), `form/pron` (IPA, sometimes), `gramGrp/pos` (`n`,`v`,`adj`,`adv`,`pn`; missing
  for some phrases), `sense` → `def` (short English sense label) + `cit[@type=trans]/quote` (Russian, with stress marks).
- No inflected forms (`considered`, `claims` not found), no examples, no full definitions.

### Kaikki / Wiktextract (English Wiktionary)
- https://kaikki.org/dictionary/English/ — extracted 2026-10-30 from the enwiktionary dump of 2026-10-01; updated regularly.
  Postprocessed English JSONL ≈ **3.4 GB** (`kaikki.org-dictionary-English.jsonl`); raw all-language extract 24.8 GB.
  Per-word JSONL is available at `/dictionary/English/meaning/<c>/<co>/<word>.jsonl` (used for testing).
- Fields used: `word`, `pos`, `senses[].glosses`, `senses[].examples`, `senses[].tags`, `senses[].form_of`, `sounds[].ipa`,
  `forms[]` (inflections), `translations[]` (`code: "ru"`, `word`, `sense`).
- Licence: data comes from Wiktionary (CC BY-SA 4.0 / GFDL); wiktextract code is MIT. Kaikki asks for a citation/link.
- Russian translations in Kaikki and in FreeDict/WikDict come from the **same English Wiktionary translation tables**, so
  FreeDict adds little; it is kept as a cheap secondary source (merged, deduplicated).
- Kaikki Russian dictionary (Russian words with English glosses + inflection tables) is available as a separate download;
  we use it only for Russian **form → lemma** mappings.
- Audio (`sounds[].mp3_url/ogg_url`) points to Wikimedia Commons (online, per-file licences) — not used in the MVP.

## 2. Sample word test results

FreeDict 2026.12.07 (stress marks shown as in data):

| Word | Result |
|---|---|
| consider (v) | /kənˈsɪd.ə/; 3 senses: think of doing → обду́мывать, обду́мать; think about seriously → рассма́тривать, обду́мывать, обду́мать, рассмотре́ть; assign some quality to → рассма́тривать, счита́ть |
| surroundings (n) | /səˈɹaʊndɪŋz/; окре́стности, окру́га, око́лица |
| claim (n) | 4 senses: law (прете́нзия, иск, реклама́ция, тре́бование вы́платы), ownership (прете́нзия, пра́во, притязание), statement (утвержде́ние, заявле́ние, объявле́ние) |
| claim (v) | 4 senses: претендова́ть (на), заявля́ть прете́нзии…; тре́бовать компенса́ции; утвержда́ть, заявля́ть, тверди́ть |
| struggle (n/v) | борьба́, бой, би́тва / боро́ться, би́ться, дра́ться, сража́ться |
| overwhelming (adj) | ошеломля́ющий, подавля́ющий |
| overwhelm (v) | 3 senses: зава́ливать, поглоща́ть / захлёстывать, переполня́ть / подавля́ть, сокруша́ть … |
| considered, claims, surrounding | **not found** (no forms) |
| give up | 6 senses (бро́сить, прекрати́ть, сдава́ться, уступи́ть …) |
| look forward to | ждать с нетерпе́нием, предвкуша́ть |
| take into account | учи́тывать, принима́ть во внима́ние … |
| break the ice, come up with, by the way | present |

Kaikki English (same words):

| Word | Result |
|---|---|
| consider | verb; IPA (RP, GA); 9 senses with 4+ examples; forms considers/considering/considered; RU only for 3 senses (same as FreeDict) |
| surroundings | two entries: "plural of surrounding" (form-of) and plural-only noun with 2 senses, 4 examples; RU окре́стности, окру́га, око́лица |
| claim | noun (6+ senses) and verb (6+ senses), each with RU per sense; forms claims/claiming/claimed |
| struggle | noun + verb; verb sense "to have difficulty with something" has **no** RU translation |
| overwhelming | verb form-of overwhelm; adj (3 senses, 4 examples, RU ошеломля́ющий, подавля́ющий); noun |
| considered | form-of consider (past) **and** adj "carefully thought out" (no RU) |
| claims | form-of claim (noun plural, verb 3sg) |
| surrounding | form-of surround; noun (2 senses, no RU) |
| struggling | form-of struggle; adj (no gloss); noun (RU боре́ние) |

**Conclusions**
1. Multiple meanings, multiple translations and multiple parts of speech are well represented.
2. Translation coverage is uneven per sense; common translations can be missing (`consider` → думать/полагать/учитывать;
   `struggle` "have difficulty"). ⇒ editable personal translations and the `alternative` outcome.
3. Inflected forms must be resolved through Kaikki `forms`/`form_of` (FreeDict has none).
4. IPA present for all tested single words; missing for most multi-word expressions in FreeDict.
5. Examples exist in Kaikki for main senses; none in FreeDict.
6. Russian strings carry stress marks (U+0301) and parentheses (`претендова́ть (на)`) ⇒ BR-NORM.

## 3. FSRS
- **ts-fsrs 6.0.1** (2026-11-22, MIT, open-spaced-repetition): only maintained full TS implementation. v6 is a breaking
  release: new `DefaultScheduler` API (camelCase card fields, `elapsed_days` removed), default model **FSRS-7**,
  requires **Node ≥ 24**. Supports FSRS-6 via `version: 'FSRS-6'`, `review`, `preview`, `rollback`, `forget`, reschedule/replay.
- Alternatives: femto-fsrs 2.0 (minimal FSRS-5), fsrs.js 1.2 (abandoned, recommends ts-fsrs), fsrs-rs-nodejs (native, low-level/optimizer).
- Verified by running: New → Good (FSRS-6, default steps) → Learning 10 min; with `learningSteps: []` a New card gives
  Again 1 d / Hard 2 d / Good 3 d. Cards must be rehydrated with real `Date` objects after JSON/DB round-trips.
- Same-session repeated reviews inflate intervals (e.g. mature card lapse + 3 retry Goods: 6 d vs 5 d in FSRS-6; 15.8 d vs
  12.3 d in FSRS-7) ⇒ retries must not feed FSRS (Anki also counts only the first review per day for true retention).
- FSRS-6 stability = days until recall probability falls to 90 % → "21-day mature" convention is meaningful. FSRS-7
  stability does not have this meaning ⇒ pin FSRS-6.
- FSRS-6 counts days by UTC calendar date in ts-fsrs; for Europe/Budapest the day boundary is 01:00/02:00 local time — acceptable.

## 4. Web Speech API
- Chrome: `webkitSpeechRecognition` since 33, unprefixed since 139; Edge mirrors Chrome but uses Microsoft cloud;
  Firefox 160 supports it; Safari prefixed.
- Default (cloud) recognition sends audio to a remote service (Google in Chrome). On-device: `processLocally`,
  `SpeechRecognition.available()` / `install()` (Chrome 139+, language packs ~60 MB, install needs a user click).
  **ru-RU on-device availability not confirmed**; Edge's on-device model (Canary/Dev 150, flag) lists no ru-RU.
- Edge cloud recognition outages reported (v134; v147/148 April–June 2026).
- `lang` per recognition instance (en-US / ru-RU per card); `maxAlternatives` is a maximum, engines may return fewer;
  requires secure context (`http://localhost` qualifies); errors: not-allowed, no-speech, network, audio-capture,
  language-not-supported, service-not-allowed, aborted.
- `speechSynthesis.getVoices()` loads asynchronously (`voiceschanged`); Chrome's Google voices are online; Edge has many
  online Natural voices; choose voices by `lang` prefix.
- Testing: Playwright cannot use real recognition reliably ⇒ fake recognizer via the adapter interface.

## 5. PDF.js + Nuxt, backend, database
- **Nuxt 3 reached end of life on 2026-07-31**; Nuxt 4.7.1 current (Node `^22.22.3 || ^24.15.0 || >=26`).
- `pdfjs-dist` 6.5.438 (ESM only). Modern build uses `Math.sumPrecise` etc. ⇒ Chrome/Edge 147+ (current stable is far
  newer); legacy build for older browsers. Must run client-only (DOMMatrix etc.); worker via Vite `?url`; `TextLayer`
  class gives `textDivs` / `textContentItemsStr`; `getDocument({ data })` works with a local `ArrayBuffer` (no upload).
- Fastify 5.12.x; fastify-type-provider-zod 7 (Zod ≥ 4.1.5); Zod 4.6.
- Drizzle ORM 0.45.4 stable, 1.0.0-rc.6 not GA; drizzle-kit 0.31.11; supports GIN/opclass indexes; custom SQL migrations.
- PostgreSQL 19.0 released 2026-11-19; choose 18.x for maturity. `pg_trgm`, `unaccent` ship in the official image
  (trusted extensions). PG 18 image: mount `/var/lib/postgresql`.
- Vitest 5.1, Playwright 1.66, @testcontainers/postgresql 12.2.

## 6. Requirement analysis — gaps and ambiguities found

| # | Finding | Resolution |
|---|---|---|
| 1 | "Any valid dictionary translation accepted" is ambiguous for RU→EN | `alternative` outcome (D2) |
| 2 | Spec order "New first" can starve due reviews | New-card cap proposal (D1) |
| 3 | Directions: one FSRS state or two | Two cards (D4); one word once per session |
| 4 | "Well learned" needs an FSRS-based definition | RU→EN card, S ≥ 21 d, R ≥ 0.80 (D3; 0.90 would drop cards on their due day) |
| 5 | Saving inflected form vs lemma | Lemma by default, user can choose form (BR-VOC-03) |
| 6 | Dictionary re-import could break links to personal data | Link by normalized headword + translation snapshot (ADR-0009) |
| 7 | Missing translations / dictionary errors | Editable practice translations; needs-translation status |
| 8 | Retry-round FSRS effect | Logged only (ADR-0005) |
| 9 | "Current PDF" without PDF storage | PDF.js fingerprint on reading session and occurrence |
| 10 | Typo vs different real word (`clam`/`claim`) | Real-word guard (BR-EVAL-07) |
| 11 | Russian inflected answers | Russian form table (D7) |
| 12 | Hint semantics undefined | First letters + length, one level (BR-HINT) |
| 13 | Session interruption / reload | Server-side state, one active session, early finish (BR-SES-06/07) |
| 14 | Recognition repeated failure | Typing offered after 3 failures (PRODUCT_SPEC F4) |
| 15 | Delete vs suspend semantics | BR-VOC-07 |
| 16 | Nuxt 3 EOL | Nuxt 4 (D5) |
