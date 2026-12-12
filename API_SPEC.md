# API specification

Status: **Accepted** (2026-12-11). Base path `/api`. JSON over HTTP, served by Fastify on `127.0.0.1`.
All request/response bodies are Zod schemas in `packages/contracts`; the server validates every request and (in
development/test) every response. Schemas are strict (unknown properties rejected). Ids are integers. Timestamps are
ISO-8601 UTC strings.

## 1. Conventions

- Success: `200`, `201` (created), `204` (no content).
- Errors: `application/problem+json`:
  ```json
  { "type": "about:blank", "title": "Validation failed", "status": 400, "code": "VALIDATION_ERROR",
    "detail": "size must be one of 10, 20, 30, 50", "errors": [{ "path": "size", "message": "Invalid option" }] }
  ```
- Error codes:
  | Code | Status | When |
  |---|---|---|
  | `VALIDATION_ERROR` | 400 | schema violation |
  | `NOT_FOUND` | 404 | unknown id |
  | `CONFLICT` | 409 | active session exists (body has `activeSessionId`); duplicate translation; word text collides |
  | `SESSION_NOT_ACTIVE` | 409 | answering a finished session |
  | `ITEM_NOT_CURRENT` | 409 | item is not the current one, or main answer already given |
  | `IDEMPOTENCY_KEY_REUSED` | 409 | same `clientAttemptId`, different payload |
  | `NO_ELIGIBLE_CARDS` | 422 | session cannot start; body has `reason` |
  | `SELECTION_TOO_LONG` | 422 | lookup `q` > 80 chars or > 8 words |
  | `DICTIONARY_NOT_IMPORTED` | 503 | lookup before import |
  | `HOST_NOT_ALLOWED` / `ORIGIN_NOT_ALLOWED` | 403 | security hooks (ARCHITECTURE §9) |
  | `UNSUPPORTED_MEDIA_TYPE` | 415 | mutating request with a body that is not `application/json` |
  | `PAYLOAD_TOO_LARGE` | 413 | request body over the server limit (1 MB) |
  | `INTERNAL` | 500 | bug |
- Lists: `?limit=` (1–200, default 50) and `?offset=`; responses `{ items, total }`.
- Mutating requests must have `Content-Type: application/json`.

## 2. Health and meta

| Method | Path | Response |
|---|---|---|
| GET | `/api/health` | `{ status: "ok", db: "ok", dictionary: { imported: boolean } }`; database unreachable → 503 `{ status: "error", db: "error", … }` |
| GET | `/api/dictionary/sources` | `[{ code, name, version, license, licenseUrl, attribution, sourceUrl, importedAt }]` |

## 3. Dictionary

### GET `/api/dictionary/lookup?q=<text>&sentenceStart=<bool>`
`q`: the selection (original case). `sentenceStart` (optional, default `false`): the selection begins a sentence; used
for proper-noun ranking (BR-DICT-03 step 1: `March` inside a sentence ranks the month first).
```json
{
  "query": "considered",
  "matches": [
    { "headword": "considered", "matchType": "exact",
      "entries": [ { "pos": "adj", "ipa": ["/kənˈsɪdəd/"], "tags": [],
        "senses": [ { "gloss": "Having been carefully thought out", "hint": null, "tags": [], "examples": [ {"text": "…"} ],
                      "translations": [] } ] } ] },
    { "headword": "consider", "matchType": "lemma", "formTags": ["participle", "past"],
      "entries": [ { "pos": "verb", "ipa": ["/kənˈsɪd.ə/"], "tags": [],
        "senses": [ { "gloss": "To think about seriously.", "hint": null, "tags": ["transitive"], "examples": [],
                      "translations": [ { "text": "рассма́тривать", "source": "kaikki-en" } ] },
                    { "gloss": null, "hint": "hold an opinion", "tags": [], "examples": [],
                      "translations": [ { "text": "полага́ть", "source": "kaikki-en" } ] } ] } ] }
  ],
  "suggestions": [],
  "userWord": { "id": 12, "text": "consider", "lifecycle": "active", "learning": "learning",
                "translations": ["рассматривать", "считать"] }
}
```
`matchType`: `exact` | `lemma` (inflected form) | `variant` (spelling variant or misspelling; `formTags` then contains
`misspelling`) | `phrase_lemma`. `formTags`: grammatical tags of the selected form for `lemma`/`variant` matches (union over the lemma's parts of
speech, e.g. `claims` → plural + third-person singular). Matches by compact key only follow headword and lemma matches;
lemma matches skip capitalized headwords when a lower-case one exists (`better` → good, not the name Good).
A sense with `gloss: null` is a **translation-only sense**: the translation table's sense label did not match any
definition (or the headword exists only in FreeDict); `hint` carries that label. Each translation has `source`
(`kaikki-en` or `freedict-eng-rus`); FreeDict translations follow Kaikki's within a sense. `suggestions` (when `matches` is empty): up to 5 `[{ headword, similarity }]`.
`userWord` per BR-DICT-04 (matched by compact key, includes custom words not in the dictionary), else `null`
(`translations`: the word's active translations in the user's order).
Errors: `400 VALIDATION_ERROR` when `q` has no Latin letter after normalization; `422 SELECTION_TOO_LONG`;
`503 DICTIONARY_NOT_IMPORTED`.

### GET `/api/dictionary/suggest?q=<prefix>&limit=10`
Autocomplete for manual add: `[{ headword, pos: string[] }]`, headwords starting with `normalizeKey(q)`, shortest
first. `limit` 1–20 (default 10).

## 4. Reading sessions

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/reading-sessions` | `{ pdfFingerprint, fileName, pageCount, fileSize }` | `201 { id, pdfFingerprint, fileName, pageCount, wordsInDocument }` |
| GET | `/api/reading-sessions/:id` | – | same shape (used to restore "current PDF" after reload) |

Limits: `pdfFingerprint` 1–200 characters, `fileName` 1–255, `pageCount` 1–100,000, `fileSize` ≥ 0 bytes; unknown
fields → 400 (the file itself is never sent). `wordsInDocument`: number of distinct words with an occurrence whose
fingerprint equals the session's (any session of the same PDF, BR-OCC-04). Unknown id → `404 NOT_FOUND`.

## 5. Vocabulary

Two independent axes: **lifecycle** `active | suspended | needs_translation` (derived) and **learning**
`new | learning | well_learned` (from the `ru_en` card, BR-STAT-02).

### GET `/api/words`
Query: `search` (English text or Russian translations), `lifecycle`, `learning`, `pdfFingerprint`, `sessionId`
(words of a session; `failedOnly=true` for its mistakes; Phase 5), `sort` (`created_desc` default, `alpha`, `due_asc`,
`mistakes_desc`), `limit`, `offset`.
Item: `{ id, text, lifecycle, learning, translationsPreview: string[], nextDueAt, mistakes, createdAt }`.
`search`: substring of the English text (also by compact key, `wellknown` finds `well-known`), or, when it contains
Cyrillic, of an active translation (stress marks and ё ignored). `translationsPreview`: the first 3 active translations.
`nextDueAt`: the earliest due date of the word's reviewed cards, `null` while both are New (`due_asc` puts those last).
`mistakes`: 0 until practice exists (Phase 5).

### POST `/api/words` — add or reuse
```json
{ "text": "consider",
  "dictionarySelection": { "headword": "consider", "pos": ["verb"] },
  "translations": [ { "text": "думать" } ],
  "occurrence": { "readingSessionId": 3, "pageNumber": 14, "selectedText": "considered",
                  "contextSentence": "She considered the offer carefully.", "selectionStart": 4, "selectionEnd": 14 } }
```
- `dictionarySelection`: the headword (and optionally POS) chosen in the popup; the snapshot uses exactly that headword
  (BR-VOC-04). `null` for words not in the dictionary. Its compact key must equal the compact key of `text` (else 400).
  `pos` omitted = all parts of speech; `[]` = none (no dictionary translations are copied).
- `translations`: optional user translations. If the word has no dictionary translations and none are given, it is saved
  as needs translation (BR-VOC-06).
- `occurrence`: optional; the server copies fingerprint and file name from the reading session (404 if unknown;
  400 if `pageNumber` exceeds its page count).
  `contextSentence` is NFC-normalized first; offsets are JavaScript string indexes into it (BR-NORM-08).
- Response `201 { word: WordDetail, created: true }` or `200 { word: WordDetail, created: false, occurrenceAdded: boolean }`.

### GET `/api/words/:id` → `WordDetail`
```json
{ "id": 12, "text": "consider", "lifecycle": "active", "learning": "learning", "ipa": "/kənˈsɪd.ə/",
  "translations": [ { "id": 1, "text": "рассма́тривать", "pos": "verb", "senseGloss": "think about seriously",
                      "origin": "dictionary", "isActive": true, "ordinal": 0 } ],
  "cards": [ { "direction": "ru_en", "state": "review", "dueAt": "…", "stability": 12.4, "retrievability": 0.93,
               "reps": 4, "lapses": 1, "lastReviewAt": "…" } ],
  "occurrences": { "items": [ { "id": 5, "fileName": "book.pdf", "pageNumber": 14, "selectedText": "considered",
                     "contextSentence": "…", "selectionStart": 4, "selectionEnd": 14, "createdAt": "…" } ], "total": 1 },
  "stats": { "attempts": 9, "mistakes": 3, "lastAttemptAt": "…" },
  "createdAt": "…", "updatedAt": "…" }
```
`occurrences` holds the newest 20; more via `GET /api/words/:id/occurrences?limit&offset` (`{ items, total }`).
`ipa`: first IPA of the word's dictionary entry, or `null`. `retrievability` is `null` for New cards. `stats` are zeros
until practice exists (Phase 5).

### Other word endpoints
| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/words/:id/attempts?limit&offset` | – | Phase 5. `[{ createdAt, sessionId, direction, round, inputMethod, recognizedText, confirmedAnswer, outcome, overridden, fsrsRating, hintUsed }]` |
| PATCH | `/api/words/:id` | `{ text?, lifecycle?: "active"\|"suspended" }` | BR-VOC-07/11/12; 409 on text collision |
| POST | `/api/words/:id/translations` | `{ text }` | re-activates if it exists inactive; 409 if active duplicate |
| PATCH | `/api/words/:id/translations/:tid` | `{ isActive?, text? }` | `text` only for `user` origin |
| PUT | `/api/words/:id/translations/order` | `{ ids: number[] }` | full order, one transaction |
| DELETE | `/api/words/:id/translations/:tid` | – | `user` origin only |
| POST | `/api/words/:id/occurrences` | occurrence object | idempotent (BR-OCC-02): `201 { word: WordDetail, occurrenceAdded: true }` or `200 { …, occurrenceAdded: false }`; 404 unknown word or reading session; 400 `pageNumber` > the session's page count or offsets outside the sentence |
| POST | `/api/words/:id/reset` | – | BR-VOC-08 |
| DELETE | `/api/words/:id` | – | permanent → `204` |

PATCH word, reset and the translation endpoints (POST, PATCH, PUT order, DELETE) return the updated `WordDetail`.
Errors: `400` for editing or deleting a dictionary translation or an `ids` list that is not the word's full set;
`404` for an unknown word or translation; `409 CONFLICT` for collisions.

## 6. Study sessions

### GET `/api/study-sessions/preview?mode&direction&size&pdfFingerprint`
Runs the same selection code without saving: `{ eligible, new, due, other, fromCurrentPdf, wouldSelect: { new, due, other }, blockedReason: string|null }`.
Also used for the "due today" badge (`mode=all&direction=mixed`).

### POST `/api/study-sessions`
`{ "mode": "current_pdf", "direction": "mixed", "size": 20, "pdfFingerprint": "…", "replaceActive": false }`
- `201 SessionState`. With `replaceActive: true` the existing active session is abandoned and the new one created in one transaction.
- `409 CONFLICT { activeSessionId }`; `422 NO_ELIGIBLE_CARDS { reason }`.

### GET `/api/study-sessions/active` → `200 { session: SessionState | null }`
### GET `/api/study-sessions/:id` → `SessionState`

`SessionState`:
```json
{ "id": 7, "status": "active", "phase": "main", "mode": "current_pdf", "direction": "mixed",
  "pdf": { "fingerprint": "…", "fileName": "book.pdf" }, "startedAt": "…",
  "progress": { "mainTotal": 20, "mainAnswered": 5, "retryRemaining": 2, "skipped": 0 },
  "current": { "itemId": 101, "round": "main", "direction": "ru_en", "reask": false,
    "prompt": { "kind": "ru_en", "translations": ["рассматривать", "считать"], "pos": "verb" },
    "hint": null, "answerLanguage": "en" } }
```
`en_ru` prompt: `{ "kind": "en_ru", "text": "consider", "ipa": "/kənˈsɪd.ə/", "pos": ["verb"] }`.
`current` is `null` when the session is finished. `answerLanguage` is `en`/`ru`; the web app maps it to a recognition
locale from its settings.

### POST `/api/study-sessions/:id/hint`
`{ itemId }` → `{ hint: "c _ _ _ _ _ _ _ (8)" }` (marks `hint_used_main` in the main round; idempotent).

### POST `/api/study-sessions/:id/attempts`
```json
{ "clientAttemptId": "6f1c…", "itemId": 101, "answer": "consider", "dontKnow": false,
  "input": { "method": "voice", "recognizedText": "consider",
             "alternatives": [ { "transcript": "consider", "confidence": 0.92 } ], "recognitionCount": 1 } }
```
Order of checks (BR-SES-10): lock session → idempotency lookup → session active → item current (and `pending` for a
main answer). `answer` is required (1–200 chars after trim) unless `dontKnow: true`.
Response `200`:
```json
{ "evaluation": { "attemptId": 555, "outcome": "typo", "matchedAnswer": "consider", "expected": ["consider"],
                  "allValid": ["consider"], "editDistance": 1, "fsrsRating": "hard", "round": "main",
                  "reaskRequired": false, "canOverride": true },
  "word": { "id": 12, "text": "consider", "ipa": "/kənˈsɪd.ə/", "translations": ["рассматривать", "считать"] },
  "context": { "sentence": "She considered the offer carefully.", "fileName": "book.pdf", "pageNumber": 14 },
  "nextReview": { "direction": "ru_en", "dueAt": "2026-12-15T09:00:00Z" },
  "session": SessionState }
```
`fsrsRating`/`nextReview` are `null` in the retry round and when `reaskRequired` (alternative). A replayed request returns
the stored evaluation and the **current** `SessionState`.

### POST `/api/study-sessions/:id/attempts/:attemptId/override` — "Accept my answer" [D9]
`{ "addAsTranslation": false }` → same response shape as an attempt (BR-EVAL-10). Only for the latest attempt of an item
with outcome `incorrect` or `typo`.

### POST `/api/study-sessions/:id/finish` → `SessionSummary` (status `abandoned` if unfinished)
### GET `/api/study-sessions/:id/summary` → `SessionSummary`
```json
{ "id": 7, "status": "completed", "durationSec": 540,
  "counts": { "cards": 20, "correctFirstTime": 14, "typos": 2, "alternatives": 0, "mistakes": 4, "retryAttempts": 6,
              "failedFinal": 0, "skipped": 0 },
  "items": [ { "wordId": 12, "text": "consider", "direction": "ru_en", "mainOutcome": "typo", "fsrsRating": "hard",
               "retryAttempts": 0, "nextDueAt": "…" } ] }
```
`counts` come from the frozen `summary` for finished sessions; `items` omit deleted words.

## 7. Statistics

### GET `/api/stats/overview`
```json
{ "practisable": 240, "wellLearned": 61, "wellLearnedPct": 25.4, "learning": 120, "new": 59, "needAttention": 179,
  "estimatedRetentionPct": 87.2, "suspended": 4, "needsTranslation": 2,
  "definition": "RU→EN card reviewed, stability ≥ 21 days, current recall probability ≥ 80%" }
```
Percentages are `null` when their denominator is 0.
### GET `/api/stats/problem-words?limit=10`
`[{ wordId, text, mistakes, sessionsWithMistakes, lastMistakeAt, learning }]`

## 8. Settings

GET `/api/settings` → `Settings` (stored values merged over defaults); PUT `/api/settings` (full object) → `Settings`.
```json
{ "theme": "system", "timeZone": "Europe/Budapest", "defaultDirection": "ru_en", "defaultSessionSize": 20,
  "newCardsPerDay": 20,
  "speech": { "preferOnDevice": true, "enLocale": "en-US", "ruLocale": "ru-RU", "autoPlayAfterAnswer": true,
              "autoListenNextCard": true, "enVoice": null, "ruVoice": null, "rate": 1.0 },
  "reader": { "defaultZoom": 1.25 } }
```

## 9. Validation rules (summary)

- Text inputs are trimmed; empty after trim → 400. Word text ≤ 80 chars and ≤ 8 words; translation ≤ 120 chars;
  answer ≤ 200 chars.
- `pageNumber` ≥ 1; `contextSentence` ≤ 300 chars; `0 ≤ selectionStart < selectionEnd ≤ sentence length`.
- `size` ∈ {10,20,30,50}; `mode = current_pdf` requires `pdfFingerprint`.
- Settings: `defaultSessionSize` ∈ {10,20,30,50}; `newCardsPerDay` 0–200; `rate` 0.5–2; `defaultZoom` 0.5–3; `timeZone` is a valid IANA zone.

## 10. Test-only endpoints

Enabled only when `NODE_ENV=test`: `POST /api/test/clock { now }` (sets the server clock provider) and
`POST /api/test/reset` (truncates personal tables). Never registered in other environments (asserted by a test).
