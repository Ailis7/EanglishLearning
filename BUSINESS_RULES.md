# Business rules

This document is the **source of truth for behaviour**. Each rule has an id (`BR-…`) that code and tests
reference.

**Pending decisions.** Rules marked **[Dn]** depend on an open owner decision listed in
`IMPLEMENTATION_STATUS.md` → Open decisions. The text below describes the **recommended** option. No rule marked
[Dn] may be implemented before the owner decides; Phase 5 is blocked on D1–D3 and D8–D9. Where cheap, the rule is
implemented behind a config flag so both options are testable.

Glossary:
- **Dictionary entry** – imported, read-only linguistic data (headword + part of speech + senses + translations).
- **User word** – one item of the personal vocabulary (a word or multi-word expression).
- **Practice translation** – a Russian translation attached to a user word and used for prompts and evaluation.
- **Card** – the FSRS-scheduled unit: one per (user word, direction). Directions: `ru_en`, `en_ru`.
- **Study session** – one flashcard game. **Main round** = each selected card once. **Retry round** = repeats of failed cards.
- **Attempt** – one evaluated answer to a card in a session.
- **Local day** – calendar day in the user's time zone (setting `timeZone`, default from the browser, e.g. Europe/Budapest).

---

## 1. Text normalization (shared, `core/normalize`)

- **BR-NORM-01** `normalizeKey(text, lang)` is used for identity and lookup:
  1. remove soft hyphen (U+00AD), zero-width characters (U+200B–U+200D, U+FEFF); NBSP → space;
  2. Unicode NFKC (expands ligatures ﬁ/ﬂ);
  3. lowercase;
  4. **Latin letters**: NFD and remove all combining marks (`café` → `cafe`, `résumé` → `resume`);
     **Cyrillic**: remove only stress marks U+0301/U+0300 (keep `й`), then `ё` → `е`; then NFC;
  5. map typographic apostrophes (`’ ‘ ʼ ´ ′`) → `'`; dashes (`– — ‐ ‑`) → `-`;
  6. strip surrounding quotes/brackets/punctuation (`" “ ” « » „ ‹ › ( ) [ ] . , ; : ! ? …`);
  7. collapse whitespace; trim.
- **BR-NORM-02** `compactKey(text)` = `normalizeKey` with `-`, `'` and spaces removed. Two texts with the same
  compact key are the **same vocabulary item** (`well-known` = `well known`, `e-mail` = `email`) and an answer whose
  compact key equals an accepted answer's compact key is `correct`.
- **BR-NORM-03** `normalizeAnswer(text, lang)` = `normalizeKey` plus: remove all punctuation except intra-word `'`
  and `-`; treat `-` as a space; for `ru`, map Latin homoglyphs inside otherwise Cyrillic words to Cyrillic
  (`a→а, c→с, e→е, o→о, p→р, x→х, y→у, k→к, m→м, t→т, b→в, h→н`).
- **BR-NORM-04** Number words: digits and ordinals in an answer are expanded to words before comparison
  (`2` → `two`/`два`, `1st` → `first`, `100` → `hundred`/`сто`), for 0–100 and ordinals 1st–31st.
- **BR-NORM-05** English contractions are equivalent to their expansions (`n't`↔`not`, `can't`↔`cannot`,
  `won't`↔`will not`, `'m`↔`am`, `'re`↔`are`, `'s`↔`is`, `'ll`↔`will`, `'ve`↔`have`, `'d`↔`would`): both forms are
  generated as accepted variants.
- **BR-NORM-06** Leading `to ` (English infinitive marker) and a leading article (`a `, `an `, `the `) are removed from
  the **user's answer only**, and only when the canonical target does **not** itself start with that word
  (`a few` ≠ `few`, `a little` ≠ `little`).
- **BR-NORM-07** Display always uses the original text (with stress marks); normalization is for comparison only.
- **BR-NORM-08** Offsets stored for occurrences refer to the stored (NFC, not NFKC-normalized) context sentence.

## 2. Translation strings → accepted answers

- **BR-TRANS-01** A practice translation string expands into one or more **accepted variants**:
  - split on `;` and `,` at the top level (not inside parentheses) — each part is a variant;
  - parentheses: both "without the parenthesised text" and "parentheses removed, text kept"
    (`претендовать (на)` → `претендовать`, `претендовать на`);
  - placeholders removed: `кто-/что-/кого-/чего-/кому-/чему-/кем-/чем-/ком-/чём-` + `л.`/`либо`/`нибудь`,
    `sb`, `sth`, `someone`, `something`, `one's` (and `one's` ≈ any possessive pronoun: `my/your/his/her/our/their`);
  - a variant may end without a trailing preposition left after removing placeholders (`заботиться о` → `заботиться`).
- **BR-TRANS-02** The canonical English target expands the same way (placeholders, contractions, spelling variants).

## 3. Dictionary lookup

- **BR-DICT-01** Lookups use only the local database. No external request is made during normal use.
- **BR-DICT-02** Client pre-checks: if the selection, after `normalizeKey`, is empty or has no Latin letter, show
  "Nothing to look up" (no API call); if it contains Cyrillic, show "Not an English word" with a manual-save option.
  Selections longer than **8 words or 80 characters** show "Selection too long" (no API call).
- **BR-DICT-03** Lookup order for `q` (`normalizeKey`; a trailing possessive `'s`/`s'` is also tried without it):
  1. **Exact**: entries whose `headword_norm = q` or `headword_compact = compactKey(q)` (all parts of speech).
     If a capitalized exact headword exists (proper noun, e.g. `March`) and the selection is capitalized but not
     sentence-initial, that entry is ranked first; otherwise common-noun entries rank first.
  2. **Lemma / variant**: if `q` is a known inflected form or spelling variant (`considered` → `consider`,
     `colour` → `color`), the lemma's entries. The form's own entry (e.g. `considered` *adj*) is returned first.
  3. **Phrase lemma**: for multi-word `q`, tokens are replaced by their lemmas; at most 64 candidates are generated,
     ordered by fewest substitutions then left-to-right, and resolved with a single query; the first match wins.
  4. **Not found**: up to 5 trigram suggestions; saving anyway is allowed.
- **BR-DICT-04** The response also reports the **existing user word**, matched by compact key against `q`, every
  returned headword and every phrase-lemma candidate — so custom expressions not in the dictionary are recognised.
- **BR-DICT-05** A result groups data by part of speech and sense; each sense carries Russian translations, English
  definition, examples (≤ 3) and tags. IPA and examples are optional.
- **BR-DICT-06** Entries tagged `misspelling` are never shown as lookup results; they map to their correct form.
- **BR-DICT-07** Dictionary data can be re-imported at any time. Personal data never references dictionary rows by
  foreign key; it links by normalized headword, so a re-import never breaks personal data.
- **BR-DICT-08** Each source's name, version, licence and attribution are stored and shown on the About page.

## 4. Vocabulary management

- **BR-VOC-01** A user word is identified by `compactKey(text)`. At most one user word per key (**no duplicates**).
- **BR-VOC-02** Adding a word that already exists **reuses** it: no new cards; the new occurrence (if any) is attached;
  translations sent with the request are merged as `user` translations; the UI says "Already in your vocabulary" and
  shows its status. A **suspended** word stays suspended (the UI offers "Re-activate").
- **BR-VOC-03** The saved text is the **headword chosen in the popup**. Default: the lemma (`considered` → `consider`)
  when it has an entry; the user may choose the form's own entry instead (`considered` *adj*). The original selected
  text is kept in the occurrence.
- **BR-VOC-04** Translation snapshot on add: Russian translations of the **chosen headword only** (exact headword,
  no lemma expansion), of the parts of speech selected in the popup (default: all), at most **4 per sense**, deduplicated
  by normalized text, in dictionary order. Each keeps part of speech and sense gloss.
- **BR-VOC-05** The user can add own translations, edit own translations, deactivate/reactivate any translation and
  reorder them. Re-adding a deactivated translation reactivates it. Deactivated translations are not shown and not accepted.
- **BR-VOC-06** A word not found in the dictionary can be saved. Without an active practice translation it is
  **needs translation** (derived state) and is excluded from practice and from statistics denominators.
- **BR-VOC-07** Word lifecycle:
  - `active` – practised (if it has an active translation).
  - `suspended` – "removed from active learning": history kept, excluded from practice and statistics; re-activation
    keeps the FSRS state.
  - **Delete** – confirmed, permanent: removes the word, translations, occurrences, cards, review logs, its session items
    and attempts. Completed sessions keep their frozen summary counts (BR-SES-11).
- **BR-VOC-08** "Reset progress" re-initialises both cards to New (`forget`), writes a manual review-log row per card,
  and keeps attempt history.
- **BR-VOC-09** Every new user word gets **two cards** (`ru_en`, `en_ru`), both New, in the same transaction.
- **BR-VOC-10** Manual add uses the same lookup and rules as adding from a PDF, without an occurrence.
- **BR-VOC-11** The word text can be edited (fix a typo); 409 if the new compact key belongs to another word.
  Cards and history are kept.
- **BR-VOC-12** Changes to a word that is in the **active** session (suspend, delete, reset, all translations
  deactivated) mark its pending/retry session item `skipped` (no FSRS change). Edits to translations do not affect
  the running session, whose prompt and accepted answers are frozen (BR-SES-04).

## 5. Occurrences (from PDF)

- **BR-OCC-01** An occurrence stores: original selected text, page number (1-based), the context sentence, offsets of
  the selection in the sentence, the reading session (from which PDF fingerprint and file name are copied), timestamp.
- **BR-OCC-02** The same (user word, PDF fingerprint, page, context sentence) is stored once.
- **BR-OCC-03** A **reading session** is created when a PDF is opened. It stores file name, PDF.js fingerprint, page
  count and file size — never the file. It is not shown as a history in the UI.
- **BR-OCC-04** **Current PDF** = the PDF whose reading session id is kept in the browser's `sessionStorage` for this tab.
  It survives a page reload (the file itself must be reopened to read it) and is cleared by "Close PDF". Words
  "from the current PDF" are those with an occurrence whose fingerprint equals the current PDF's fingerprint, so a
  file opened again later still matches. (Generators that write a constant document id can make two files share a
  fingerprint; the page count must also match — known limitation.)
- **BR-OCC-05** Context sentence: the sentence containing the selection, reconstructed from the page's text layer with
  end-of-line hyphenation joined and repeated header/footer lines excluded; truncated to 300 characters around the selection.
- **BR-OCC-06** A selection touching an end-of-line hyphen is extended to the joined word before lookup (`con-`/`sider` → `consider`).
- **BR-OCC-07** A selection spanning two pages is cut to the part on the page where it starts.

## 6. Prompts

- **BR-PROMPT-01** `ru_en` prompt: up to 3 active translations of the word's **first part of speech** (lowest ordinal
  translation's POS), in the user's order, joined by " / ", with the part-of-speech label.
- **BR-PROMPT-02** `en_ru` prompt: the word, IPA (first), part(s) of speech; pronunciation can be played.
- **BR-PROMPT-03** The prompt, the hint target and the accepted-answer set are computed at selection time and frozen
  on the session item.

## 7. Answer evaluation (`core/evaluation`)

Evaluation is pure: `evaluateAnswer(item, confirmedAnswer, facts) → Evaluation`, where `facts` are dictionary facts about
the answer's tokens fetched by the service in one batched query (ARCHITECTURE §5).

- **BR-EVAL-01** Only a **confirmed**, non-empty answer is evaluated. Recognition output is shown first; the user
  confirms, picks another alternative, re-records, or edits it as text. An empty transcript counts as `no-speech`.
- **BR-EVAL-02** Accepted answers (frozen on the item):
  - `en_ru`: variants (BR-TRANS-01) of all active practice translations.
  - `ru_en`: variants (BR-TRANS-02) of the canonical word, plus its spelling variants (`color`/`colour`).
- **BR-EVAL-03** Outcomes, checked in this order:
  1. `dont_know` – "I don't know" pressed.
  2. `correct` – `normalizeAnswer(answer)` equals an accepted variant, or the compact keys are equal (BR-NORM-02),
     or the answer is a spelling variant of an accepted answer.
  3. `correct_form` – **[D2]** the answer is an allowed inflected form of an accepted answer: lemma(answer) = lemma(accepted),
     with form tags limited to: EN plural, 3rd person singular, past, past participle, `-ing`; RU case, number, gender,
     tense, person, and the **aspect partner** of a verb (`рассмотреть` for `рассматривать`). Comparatives, superlatives,
     participles and adverbial participles are not allowed (`better` ≠ `well`, `подавляющий` ≠ `подавлять`).
  4. `alternative` – **[D2]** `ru_en` only: the answer is a different English headword that has one of the **prompted**
     Russian translations (e.g. prompt `считать`, answer `count`). Not graded yet: the user is asked once more
     ("Correct, but we're looking for another word") — see BR-EVAL-11.
  5. `typo` – within the typo threshold of an accepted variant and not a different real word (BR-EVAL-06/07).
  6. `incorrect` – anything else.
- **BR-EVAL-04** Case, harmless punctuation, whitespace, `ё`/`е`, stress marks and Latin diacritics are ignored (BR-NORM).
- **BR-EVAL-05** Forms data: English forms and spelling variants from Kaikki English (`forms`, `form_of`, `alt_of`);
  Russian forms and aspect pairs from Kaikki Russian. Multi-word answers are lemmatized per token.
- **BR-EVAL-06** Typo distance = Damerau–Levenshtein (optimal string alignment) on normalized strings, per word, against
  each accepted variant. Threshold per word by that word's length (characters):
  | Length | Max distance |
  |---|---|
  | 1–3 | 0 |
  | 4–7 | 1 |
  | 8+ | 2 |
  Multi-word: the word count must match (after BR-NORM-02 compaction rules) and **every** word must be within its own
  threshold; the total distance is reported.
- **BR-EVAL-07** Real-word guard, applied **per word**: if an answer word differs from the corresponding accepted word,
  and the answer word is itself a word of the answer language (lexicon below) and not a form of the accepted word,
  the outcome is `incorrect`, not `typo` (`clam` for `claim`, `look onto` for `look into`, `оказаться` for `отказаться`).
  Lexicons: **EN** = Kaikki English headwords and forms, excluding entries tagged misspelling, obsolete, archaic,
  dialectal, rare, abbreviation, proper noun; **RU** = Kaikki Russian lemmas and forms plus all Russian translation strings.
  If the RU lexicon is unavailable, the Russian typo threshold is 0.
- **BR-EVAL-08** After every outcome the result shows the canonical answer(s) and all valid answers; for `typo` the
  correct spelling is highlighted; for `correct_form` the canonical form is shown.
- **BR-EVAL-09** The evaluation reports: outcome, matched accepted answer, expected answer(s), edit distance (typo).
- **BR-EVAL-10** **"Accept my answer"** **[D9]**: after an `incorrect` or `typo` main-round result, the user may mark the
  answer as correct. The FSRS review is rolled back (review-log snapshot) and re-applied as Good (Hard if a hint was
  used), the item leaves the retry queue, the attempt is marked `overridden`, and the user is offered to add the answer
  as a practice translation (`en_ru`) . In the retry round it simply finishes the item.
- **BR-EVAL-11** `alternative` re-ask **[D2]**: the item stays current, the user answers again (once). The FSRS rating is
  derived from the second answer: target `correct`/`correct_form`/`typo` → **Hard**; `incorrect`/`dont_know`/another
  `alternative` → **Again** (and the card goes to the retry queue). Both attempts are stored.

## 8. Hints

- **BR-HINT-01** One hint level: first letter of each word and the letter count per word, e.g. `g _ _ _  u _ (4+2)`.
  Target: the canonical word (`ru_en`) or the first active translation (`en_ru`).
- **BR-HINT-02** If a hint was requested before the main-round answer, a successful main-round answer is rated Hard.
  Hints are also available in the retry round (no rating effect).

## 9. FSRS integration (`core/scheduling`)

- **BR-FSRS-01** Library `ts-fsrs` 6.x (MIT). Scheduler created once at server start:
  `DefaultScheduler({ version: 'FSRS-6', desiredRetention: 0.9, learningSteps: [], relearningSteps: [],
  enableShortTerm: true, enableFuzz: true, maximumInterval: 36500 })`. With empty steps every reviewed card is in
  state Review; states Learning/Relearning are not used. Fuzz is disabled in tests except a dedicated bounds test.
- **BR-FSRS-02** Ratings used: **Again, Hard, Good** (and Manual for resets). Easy is never used. No response timer.
- **BR-FSRS-03** Rating of a main-round item:
  | Main-round result | Hint used | Rating |
  |---|---|---|
  | `incorrect`, `dont_know` | any | Again |
  | `typo` | any | Hard |
  | `correct`, `correct_form` **[D2]** | yes | Hard |
  | `correct`, `correct_form` **[D2]** | no | Good |
  | `alternative` then second answer | any | BR-EVAL-11 |
- **BR-FSRS-04** **One FSRS review per card per local day.** The scheduler is called once per session item, with the
  item's main-round result, in the same transaction as the attempt. Retry-round attempts never update FSRS. A card
  reviewed earlier the same local day is not selected again for FSRS review (BR-SEL-02).
- **BR-FSRS-05** New card: the card row is inserted first, then `newCard({ now, cardId: card.id })` initialises its
  FSRS fields (stability 0, difficulty 0, state New).
- **BR-FSRS-06** Every review (and reset) writes a review-log row with the pre-review snapshot, rating and review time.
  Rollback is only used by "Accept my answer" (BR-EVAL-10), and only for the card's latest log row.
- **BR-FSRS-07** FSRS runs on the backend; `now` comes from the server clock provider (overridable in tests). If
  `now < last_review_at` (clock moved back), `now` is clamped to `last_review_at`.
- **BR-FSRS-08** Retrievability `R(now)` = `model.forgettingCurve({stability, difficulty}, elapsedDays)` with elapsed days
  counted the same way as the scheduler (UTC calendar days for FSRS-6). Undefined for New cards.

## 10. Card selection (`core/selection`)

Inputs: mode (`all` | `current_pdf`), direction (`ru_en` | `en_ru` | `mixed`), size N ∈ {10, 20, 30, 50} (default 20),
current PDF fingerprint, `now`, local-day boundaries, `newCardsPerDay` setting. One `now` is used for the whole selection.

- **BR-SEL-01** Eligible: cards of `active` words with at least one active translation, in the requested direction(s),
  excluding cards already reviewed today (BR-FSRS-04).
- **BR-SEL-02** Buckets:
  - **New** – `state = New`. Order: word `created_at` ascending, then card id.
  - **Due** – reviewed before and `due_at` < start of the next local day. Order: lowest `R(now)` first, then `due_at`, then card id.
  - **Other** – reviewed before, not due. Order: earliest `due_at`, then card id.
- **BR-SEL-03** `mixed`: first choose one card per word: prefer Due over New over Other; both Due → lower R; both New →
  directions alternate in selection order (exact half/half); both Other → earlier `due_at`. Then bucket.
- **BR-SEL-04** New-card limits **[D1]**:
  1. `newBudget = min(N, newCardsPerDay − new cards already introduced today)` (default `newCardsPerDay = 20`);
  2. if any Due card exists, `newQuota = min(newBudget, floor(N / 2))`, else `newQuota = newBudget`;
  3. fill: New up to `newQuota` → Due → remaining New up to `newBudget` → Other.
  Without D1 approval the order is plain New → Due → Other with no limits.
- **BR-SEL-05** `current_pdf` priority (P = cards with an occurrence in the current PDF, G = all others), the New
  quota computed once over N: P-New → P-Due → G-Due → P-Other → G-New → G-Other, each list honouring BR-SEL-04.
  If P is empty, the session behaves like `all` and the UI says "No words from this PDF yet".
- **BR-SEL-06** A user word appears **at most once** per session.
- **BR-SEL-07** Fewer than N eligible → the session has all of them (≥ 1). None → the session cannot start; reason:
  `no_words` | `all_need_translation` | `all_suspended` | `all_reviewed_today`.
- **BR-SEL-08** Main-round order: review cards in selection order, New card k (0-based, of m) inserted at position
  `round((k + 1) · n / (m + 1))` where n is the session size; PDF/global origin does not affect order.

## 11. Session management and retry round (`core/session`)

- **BR-SES-01** A session has a fixed main round of the selected items (max 50 unique words).
- **BR-SES-02** Main round: each item is asked once (plus one re-ask for `alternative`). A failed item (rating Again)
  enters the retry queue; other items are finished.
- **BR-SES-03** The retry round starts after the main round. The queue contains each failed item **once**, in failure
  order. An item failed again in the retry round moves to the **end** of the queue. If it is the only item left it is
  asked again immediately.
- **BR-SES-04** Prompts and accepted answers are those frozen on the item (BR-PROMPT-03).
- **BR-SES-05** A retry item is finished on success (`correct`, `correct_form`, `typo`, accepted re-ask) or by "Accept my
  answer". Retry attempts never change FSRS; all are stored with `round = retry`.
- **BR-SES-06** Retry cap **[D8]**: after 3 failed retry attempts the item is finished as `failed_final` (answer shown).
- **BR-SES-07** The session is **completed** when no main item is pending and the retry queue is empty.
- **BR-SES-08** The user may end a session early → `abandoned`: FSRS updates already made stay; pending main items become
  `skipped`; queued retry items stay as they are (recorded as unfinished).
- **BR-SES-09** One `active` session at a time. Practice offers Continue / End and start new (one transaction). Sessions
  survive reloads (server-side state); an active session older than 7 days is offered as "End" only (frozen prompts).
- **BR-SES-10** Attempt submission: the server locks the session, looks up `clientAttemptId` **first** (same id + same
  payload → returns the stored evaluation and the current session state; same id + different payload → 409), then
  checks the item is current and, for the main round, still `pending` (otherwise 409).
- **BR-SES-11** At completion or abandonment the summary counts are **frozen** on the session row (documented exception
  to "derived data is not stored", so deleting words never changes past summaries).
- **BR-SES-12** Re-recordings before confirmation are not attempts; their count is stored on the attempt.

## 12. Statistics (`core/stats`)

Computed on request; nothing derived is stored except BR-SES-11.

- **BR-STAT-01** Population: **practisable words** = `active` words with ≥ 1 active translation. Suspended and
  needs-translation words are excluded and shown separately ("+ 4 suspended, 2 need translation") **[D3]**.
- **BR-STAT-02** A word is **well learned** **[D3]** when its `ru_en` card has `state ≠ New`, `stability ≥ 21` days and
  `R(now) ≥ 0.80`. Rationale: FSRS-6 stability = days until recall probability falls to 90 %; 21 days mirrors Anki's
  "mature" (21-day interval); R ≥ 0.80 tolerates normal due-day timing (R is 0.90 exactly when a card is due) but drops
  long-overdue cards that are probably forgotten.
- **BR-STAT-03** Partition of practisable words: **well learned** + **learning** (reviewed, not well learned) + **new**
  (`ru_en` card New) = total. **Need attention** = learning + new. Shown: counts, well-learned %, and
  **estimated retention** = mean `R(now)` over reviewed `ru_en` cards. Percentages are `null` when the denominator is 0
  (UI shows an empty state).
- **BR-STAT-04** **Most problematic words**: practisable words not well learned, ranked by number of failed attempts
  (`incorrect` + `dont_know`, all rounds and directions; overridden attempts excluded) descending, then number of sessions
  with a failure, then most recent failure. Top 10; words with no failures are not listed.
- **BR-STAT-05** Word detail: lifecycle, cards (state, due, stability, R), attempt history, mistakes, occurrences.
