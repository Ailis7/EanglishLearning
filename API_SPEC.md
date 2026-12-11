# API specification

Status: **Proposed**. Base path `/api`. JSON over HTTP, served by Fastify on `127.0.0.1`.
All request/response bodies are defined as Zod schemas in `packages/contracts`; the server validates every
request and (in development/test) every response. Ids are numbers (bigint fits in JS safe integers for this app).
Timestamps are ISO-8601 strings in UTC.

## 1. Conventions

- Success: `200` (read/update), `201` (created), `204` (no content).
- Errors: `application/problem+json`:
  ```json
  { "type": "about:blank", "title": "Validation failed", "status": 400,
    "code": "VALIDATION_ERROR", "detail": "size must be one of 10, 20, 30, 50",
    "errors": [{ "path": "size", "message": "Invalid enum value" }] }
  ```
- Error codes: `VALIDATION_ERROR` 400, `NOT_FOUND` 404, `CONFLICT` 409 (e.g. active session exists),
  `SESSION_NOT_ACTIVE` 409, `ITEM_NOT_CURRENT` 409, `NO_ELIGIBLE_CARDS` 422, `DICTIONARY_NOT_IMPORTED` 503, `INTERNAL` 500.
- Pagination: `?limit=` (1–200, default 50) and `?cursor=` (opaque); responses `{ items, nextCursor }`.

## 2. Health and meta

| Method | Path | Response |
|---|---|---|
| GET | `/api/health` | `{ status: "ok", db: "ok", dictionary: { imported: boolean } }` |
| GET | `/api/dictionary/sources` | `[{ code, name, version, license, licenseUrl, attribution, sourceUrl, importedAt, entryCount }]` |

## 3. Dictionary

### GET `/api/dictionary/lookup?q=<text>`
`q`: 1–80 chars, ≤ 8 words (else 422 `SELECTION_TOO_LONG`).
```json
{
  "query": "considered",
  "normalized": "considered",
  "matches": [
    { "headword": "considered", "matchType": "exact",
      "entries": [ { "pos": "adj", "ipa": ["/kənˈsɪdəd/"],
        "senses": [ { "gloss": "Having been carefully thought out", "tags": [], "examples": [ {"text": "…"} ],
                      "translations": [] } ] } ] },
    { "headword": "consider", "matchType": "lemma", "formTags": ["past"],
      "entries": [ { "pos": "verb", "ipa": ["/kənˈsɪd.ə/"],
        "senses": [ { "gloss": "To think about seriously.", "tags": ["transitive"], "examples": [],
                      "translations": [ { "text": "рассма́тривать", "source": "kaikki-en" } ] } ] } ] }
  ],
  "suggestions": [],
  "userWord": { "id": 12, "text": "consider", "status": "active", "learning": "learning" } 
}
```
`matchType`: `exact` | `lemma` | `phrase_lemma`. `suggestions` (when `matches` is empty): `[{ headword, similarity }]`.
`userWord` is the existing user word matching any returned headword, or `null`.

### GET `/api/dictionary/suggest?q=<prefix>&limit=10`
Autocomplete for manual add: `[{ headword, pos[] }]` (prefix + trigram).

## 4. Reading sessions

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/reading-sessions` | `{ pdfFingerprint, fileName, pageCount }` | `201 { id, pdfFingerprint, fileName, pageCount, openedAt, wordsInDocument: number }` |
| POST | `/api/reading-sessions/:id/touch` | – | `204` (updates `last_activity_at`) |

## 5. Vocabulary

### GET `/api/words`
Query: `search` (matches English text or Russian practice translations, trigram + prefix), `status`
(`new|learning|well_learned|suspended|needs_translation`), `pdfFingerprint`, `sort` (`created_desc` default,
`alpha`, `due_asc`, `mistakes_desc`), `limit`, `cursor`.
Item: `{ id, text, status, learning, translationsPreview: string[], nextDueAt, mistakes, createdAt }`
where `learning` ∈ `new|learning|well_learned` (from the `ru_en` card, BR-STAT-02).

### POST `/api/words` — add or reuse
```json
{ "text": "consider",
  "translations": [ { "text": "думать" } ],              
  "occurrence": { "readingSessionId": 3, "pdfFingerprint": "…", "fileName": "book.pdf",
                  "pageNumber": 14, "selectedText": "considered",
                  "contextSentence": "She considered the offer carefully.", "selectionStart": 4, "selectionEnd": 14 } }
```
- `translations` optional: extra user translations (required when the word is not in the dictionary, otherwise
  the word is saved with status needs translation).
- Response `201 { word: WordDetail, created: true }` or `200 { word: WordDetail, created: false, occurrenceAdded: boolean }`.

### GET `/api/words/:id` → `WordDetail`
```json
{ "id": 12, "text": "consider", "status": "active", "learning": "learning", "note": null,
  "translations": [ { "id": 1, "text": "рассма́тривать", "pos": "verb", "senseGloss": "think about seriously",
                      "origin": "dictionary", "isActive": true, "ordinal": 0 } ],
  "cards": [ { "direction": "ru_en", "state": "review", "dueAt": "…", "stability": 12.4, "difficulty": 5.1,
               "reps": 4, "lapses": 1, "retrievability": 0.93 } ],
  "occurrences": [ { "id": 5, "fileName": "book.pdf", "pageNumber": 14, "selectedText": "considered",
                     "contextSentence": "…", "selectionStart": 4, "selectionEnd": 14, "createdAt": "…" } ],
  "stats": { "attempts": 9, "mistakes": 3, "lastAttemptAt": "…" },
  "createdAt": "…", "updatedAt": "…" }
```
Dictionary details for a word are fetched with `GET /api/dictionary/lookup?q=<text>`.

### GET `/api/words/:id/attempts?limit&cursor`
`[{ createdAt, sessionId, direction, round, inputMethod, recognizedText, confirmedAnswer, outcome, fsrsRating, hintUsed }]`

| Method | Path | Body | Notes |
|---|---|---|---|
| PATCH | `/api/words/:id` | `{ status?: "active"\|"suspended", note?: string\|null }` | suspend / re-activate |
| POST | `/api/words/:id/translations` | `{ text }` | add user translation; 409 if duplicate |
| PATCH | `/api/words/:id/translations/:tid` | `{ isActive?, text?, ordinal? }` | `text` editable for `user` origin only |
| DELETE | `/api/words/:id/translations/:tid` | – | `user` origin only; dictionary ones are deactivated instead |
| POST | `/api/words/:id/occurrences` | occurrence object | idempotent by BR-OCC-02 |
| POST | `/api/words/:id/reset` | – | BR-VOC-08 |
| DELETE | `/api/words/:id` | – | permanent (UI confirms first) → `204` |

## 6. Study sessions

### POST `/api/study-sessions`
```json
{ "mode": "current_pdf", "direction": "mixed", "size": 20, "pdfFingerprint": "…" }
```
- `201 SessionState`; `409 CONFLICT` if another session is active (body includes `activeSessionId`);
  `422 NO_ELIGIBLE_CARDS` with `reason` (`no_words` | `all_need_translation` | `all_suspended`).

### GET `/api/study-sessions/active` → `SessionState | 204`
### GET `/api/study-sessions/:id` → `SessionState`

`SessionState`:
```json
{ "id": 7, "status": "active", "phase": "main", "mode": "all", "direction": "ru_en",
  "progress": { "mainTotal": 20, "mainAnswered": 5, "retryRemaining": 2 },
  "current": { "itemId": 101, "round": "main", "direction": "ru_en",
    "prompt": { "kind": "ru_en", "translations": ["рассматривать", "считать"], "pos": "verb", "hint": null },
    "speech": { "answerLang": "en-US" } } }
```
For `en_ru`: `"prompt": { "kind": "en_ru", "text": "consider", "ipa": "/kənˈsɪd.ə/", "pos": "verb" }`.
`current` is `null` when the session is finished.

### POST `/api/study-sessions/:id/hint`
`{ itemId }` → `{ hint: "c _ _ _ _ _ _ _" }` (marks `hint_used`; idempotent).

### POST `/api/study-sessions/:id/attempts`
```json
{ "clientAttemptId": "6f1c…", "itemId": 101,
  "answer": "consider",                      
  "dontKnow": false,
  "input": { "method": "voice", "recognizedText": "consider",
             "alternatives": [ { "transcript": "consider", "confidence": 0.92 } ], "recognitionCount": 1 } }
```
Validation: `itemId` must be the current item (`409 ITEM_NOT_CURRENT`); `answer` ≤ 200 chars; `answer` required
unless `dontKnow`.
Response `200`:
```json
{ "evaluation": { "outcome": "typo", "matchedAnswer": "consider", "expected": ["consider"],
                  "allValid": ["consider"], "editDistance": 1, "fsrsRating": "hard", "round": "main" },
  "word": { "id": 12, "text": "consider", "ipa": "/kənˈsɪd.ə/", "translations": ["рассматривать", "считать", "обдумывать"] },
  "nextReview": { "direction": "ru_en", "dueAt": "2026-12-15T09:00:00Z" },
  "session": SessionState }
```
`fsrsRating` and `nextReview` are `null` in the retry round. Resubmitting the same `clientAttemptId` returns
the original response.

### POST `/api/study-sessions/:id/finish` → `SessionSummary` (status `abandoned` if unfinished)
### GET `/api/study-sessions/:id/summary` → `SessionSummary`
```json
{ "id": 7, "status": "completed", "durationSec": 540,
  "counts": { "cards": 20, "correctFirstTime": 14, "typos": 2, "alternatives": 0, "failed": 4, "retryAttempts": 6 },
  "items": [ { "wordId": 12, "text": "consider", "direction": "ru_en", "mainOutcome": "typo", "fsrsRating": "hard",
               "retryAttempts": 0, "nextDueAt": "…" } ] }
```

## 7. Statistics

### GET `/api/stats/overview`
```json
{ "activeWords": 240, "wellLearned": 61, "wellLearnedPct": 25.4, "learning": 120, "new": 59,
  "estimatedRetentionPct": 87.2, "suspended": 4, "needsTranslation": 2,
  "definition": "RU→EN card in Review with stability ≥ 21 days and current recall probability ≥ 90%" }
```
### GET `/api/stats/problem-words?limit=10`
`[{ wordId, text, mistakes, lapses, lastMistakeAt, learning }]`

## 8. Settings

GET `/api/settings` → `Settings`; PUT `/api/settings` (full object, validated) → `Settings`.
```json
{ "theme": "system", "defaultDirection": "ru_en", "defaultSessionSize": 20,
  "speech": { "preferOnDevice": true, "enLang": "en-US", "ruLang": "ru-RU", "autoPlayAfterAnswer": true,
              "enVoice": null, "ruVoice": null, "rate": 1.0 },
  "reader": { "defaultZoom": 1.25, "openPopupOnDoubleClick": true } }
```

## 9. Validation rules (summary)

- Text inputs are trimmed; empty after trim → 400. Word text ≤ 80 chars, ≤ 8 words; translation ≤ 120 chars.
- `pageNumber` ≥ 1; `contextSentence` ≤ 300 chars; offsets within the sentence length.
- `size` ∈ {10,20,30,50}; `mode = current_pdf` requires `pdfFingerprint`.
- Unknown properties are rejected (strict schemas).
