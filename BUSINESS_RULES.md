# Business rules

This document is the **source of truth for behaviour**. Each rule has an id (`BR-…`) that code and
tests reference. Rules marked **PENDING APPROVAL** are the recommended default proposed during
discovery; they are implemented as written unless the owner decides otherwise (see
`IMPLEMENTATION_STATUS.md` → Open decisions).

Glossary:
- **Dictionary entry** – imported, read-only linguistic data (headword + part of speech + senses + translations).
- **User word** – one item of the personal vocabulary (a word or multi-word expression).
- **Practice translation** – a Russian translation attached to a user word and used for prompts and evaluation.
- **Card** – the FSRS-scheduled unit: one per (user word, direction). Directions: `ru_en`, `en_ru`.
- **Study session** – one flashcard game. **Main round** = each selected card once. **Retry round** = repeats of failed cards.
- **Attempt** – one evaluated answer to a card in a session.

---

## 1. Text normalization (shared)

- **BR-NORM-01** `normalizeKey(text)` is used for identity and lookup: Unicode NFKC → lowercase →
  remove combining acute/grave accents (U+0301, U+0300; Russian stress marks) → `ё`→`е` →
  typographic apostrophes/quotes (`’ ‘ ʼ ´`) → `'` → dashes (`– — ‐`) → `-` → trim → collapse internal
  whitespace to one space → strip leading/trailing punctuation (`. , ; : ! ? " ( ) [ ] …`).
- **BR-NORM-02** `normalizeAnswer(text, lang)` = `normalizeKey` plus: remove all punctuation except
  intra-word `'` and `-`; treat `-` as a space for comparison; for `en`, drop a leading `to ` (infinitive
  marker) and a leading article `a ` / `an ` / `the `.
- **BR-NORM-03** Dictionary translations may contain optional parts in parentheses, e.g.
  `претендовать (на)`. Both variants are accepted: with the parenthesised text removed and with
  parentheses removed but text kept.
- **BR-NORM-04** Display always uses the original text (with stress marks if present); normalization is
  only for comparison and indexing.

## 2. Dictionary lookup

- **BR-DICT-01** Lookups use only the local database. No external request is made during normal use.
- **BR-DICT-02** Lookup order for a selected text `q` (after `normalizeKey`):
  1. **Exact**: dictionary entries whose normalized headword = `q` (all parts of speech).
  2. **Lemma**: if `q` is a known inflected form (e.g. `considered` → `consider`, `claims` → `claim`),
     the lemma entries. Both the form's own entry (e.g. `considered` *adj*) and the lemma are returned,
     exact match first.
  3. **Phrase lemma**: for multi-word `q`, try replacing each token by its lemma
     (`gave up` → `give up`, `looking forward to` → `look forward to`). First full match wins.
  4. **Not found**: return suggestions by trigram similarity (top 5) and allow saving anyway.
- **BR-DICT-03** A result groups data by part of speech and sense; each sense carries its Russian
  translations, English definition, examples, and tags. IPA and examples are optional (may be missing).
- **BR-DICT-04** Selections longer than **8 words or 80 characters** are not looked up as vocabulary
  items; the popup offers "Selection too long".
- **BR-DICT-05** Dictionary data can be re-imported (new source version) at any time. Personal data
  never references dictionary rows by foreign key; it links by **normalized headword**
  (see BR-VOC-03), so a re-import never breaks or deletes personal data.
- **BR-DICT-06** Each source's name, version, licence and attribution text are stored and shown on
  the About page (CC BY-SA 4.0 requirement).

## 3. Vocabulary management

- **BR-VOC-01** A user word is identified by `normalizeKey(text)`. There is at most one user word per
  normalized text (**no duplicates**).
- **BR-VOC-02** Adding a word that already exists **reuses** the existing user word: no new cards are
  created, the new occurrence (if any) is attached, and the UI says "Already in your vocabulary".
- **BR-VOC-03** The saved text is the **canonical form chosen in the popup**. By default this is the
  lemma (`considered` → `consider`) when the lemma has an entry; the user may instead save the exact
  form if it has its own entry (e.g. `considered` *adj*). The original selected text is kept in the occurrence.
- **BR-VOC-04** When a word is added, its **practice translations** are created as a snapshot of all
  Russian translations of all matching dictionary entries (deduplicated by normalized text), in
  dictionary order. Each keeps its part of speech and sense gloss for display.
- **BR-VOC-05** The user can add own practice translations, edit them, and deactivate translations that
  are wrong or unwanted. Deactivated translations are not shown in prompts and not accepted as answers.
- **BR-VOC-06** A word not found in the dictionary can be saved. It must have at least one active practice
  translation to be practised; until then its status is **needs translation** and it is excluded from sessions.
- **BR-VOC-07** Word statuses:
  - `active` – included in practice (if it has an active translation).
  - `suspended` – "removed from active learning": kept with all history and stats, excluded from
    practice and from statistics denominators. Can be re-activated (FSRS state preserved).
  - Deletion is a separate, confirmed, **permanent** action that removes the word, its translations,
    occurrences, cards, attempts and review logs. Session records keep their aggregates.
- **BR-VOC-08** "Reset progress" (`forget`) puts both cards back to New and keeps attempt history.
- **BR-VOC-09** Every new user word gets **two cards**: `ru_en` and `en_ru`, both New.
- **BR-VOC-10** Manual add uses the same lookup and the same rules as adding from a PDF, without an occurrence.

## 4. Occurrences (from PDF)

- **BR-OCC-01** An occurrence stores: original selected text, page number (1-based), the context
  sentence, character offsets of the selection in the sentence, reading session id, PDF fingerprint
  and file name, and timestamp.
- **BR-OCC-02** The same (user word, PDF fingerprint, page, context sentence) is stored once; repeated
  adds of the same spot do not create duplicate occurrences.
- **BR-OCC-03** A **reading session** is created when a PDF is opened. It stores file name, PDF.js
  fingerprint, page count and timestamps — never the file. "Current PDF" means: occurrences whose PDF
  fingerprint equals the fingerprint of the currently opened PDF (so re-opening the same file later
  still counts).
- **BR-OCC-04** Context sentence: the sentence containing the selection, reconstructed from the PDF text
  layer, with line-break hyphenation joined; truncated to 300 characters around the selection.
- **BR-OCC-05** A selection spanning two pages is cut to the part on the page where it starts.

## 5. Answer evaluation

Evaluation is a pure function `evaluateAnswer(card, confirmedAnswer, context) → Evaluation`.

- **BR-EVAL-01** Only a **confirmed** answer is evaluated. Speech recognition output is shown to the user
  first; the user confirms it, re-records, or switches to typing. Unconfirmed recognition is never graded.
- **BR-EVAL-02** Accepted answers:
  - `en_ru` card: all active practice translations of the word (BR-VOC-04/05).
  - `ru_en` card: the word itself (canonical text) plus its inflected forms (BR-EVAL-05).
- **BR-EVAL-03** Outcome classes (checked in this order):
  1. `dont_know` – user pressed "I don't know" / gave up.
  2. `correct` – `normalizeAnswer(answer)` equals an accepted answer.
  3. `correct_form` – the answer is an inflected form of an accepted answer (BR-EVAL-05).
  4. `alternative` – `ru_en` only: the answer is not the target word but a different English dictionary
     headword that has one of the **prompted** Russian translations among its translations
     (e.g. prompt `считать`, answer `count`). **PENDING APPROVAL** (see BR-FSRS-03).
  5. `typo` – the answer is within the typo threshold of an accepted answer and is not itself a different
     real word (BR-EVAL-06/07).
  6. `incorrect` – anything else, including empty input.
- **BR-EVAL-04** Case, harmless punctuation and whitespace are ignored (BR-NORM-02). Russian `ё`/`е` and
  stress marks are ignored.
- **BR-EVAL-05** Word forms: English forms come from the dictionary form table (`considered`, `considers`
  → `consider`). Russian forms come from the Russian form table imported from Kaikki Russian data
  (`окрестность` ↔ `окрестности`). For multi-word answers each token is lemmatized. If the Russian form
  table is unavailable, Russian answers fall back to exact + typo matching.
- **BR-EVAL-06** Typo distance = Damerau–Levenshtein (optimal string alignment) on normalized strings,
  compared with **each** accepted answer. Threshold by accepted-answer length (characters, spaces excluded):
  | Length | Max distance |
  |---|---|
  | 1–3 | 0 (no typos) |
  | 4–7 | 1 |
  | 8+ | 2 |
  For multi-word answers the word count must match, and each word must be within its own threshold.
- **BR-EVAL-07** Real-word guard: if the answer (normalized) is itself an existing dictionary headword or
  known form in the answer language **and** is not a form of the target, it is `incorrect`, not `typo`
  (e.g. `clam` for `claim`).
- **BR-EVAL-08** For `typo`, the correct spelling is shown and the outcome is marked "typo".
  For `correct_form` and `alternative` the canonical target is shown.
- **BR-EVAL-09** The evaluation result reports: outcome, the matched accepted answer (if any), the
  canonical expected answer(s) to display, and the edit distance (for typo).

## 6. Hints

- **BR-HINT-01** One hint level per card per session: shows the first letter of each word of the expected
  answer and the number of letters, e.g. `c _ _ _ _ _ _ _` (8). For `en_ru` the hint uses the first active translation.
- **BR-HINT-02** Requesting a hint is recorded on the session item before the answer. Any later success on
  that item is rated **Hard**.

## 7. FSRS integration

- **BR-FSRS-01** Library: `ts-fsrs` (MIT), model **FSRS-6** pinned, `desiredRetention = 0.9`,
  `learningSteps = []`, `relearningSteps = []`, `enableFuzz = true`, `maximumInterval = 36500` days.
  Each card stores its model version.
- **BR-FSRS-02** Only three ratings are used: **Again, Hard, Good**. Easy is never used. No response timer.
- **BR-FSRS-03** Rating mapping (main round only):
  | Outcome | Hint used | Rating |
  |---|---|---|
  | `incorrect`, `dont_know` | any | Again |
  | `typo` | any | Hard |
  | any success after a hint | yes | Hard |
  | `correct`, `correct_form` | no | Good |
  | `alternative` | no | **Hard** (PENDING APPROVAL) |
- **BR-FSRS-04** **One FSRS review per card per session**: the scheduler is called once, with the card's
  **first** answer in the main round, immediately when that answer is evaluated (server-side, transactional
  with the attempt). Retry-round attempts are recorded but **never** update FSRS state.
- **BR-FSRS-05** New cards are initialised by the library (`newCard`) when the word is added.
- **BR-FSRS-06** Each FSRS review writes a review-log row with the pre-review card snapshot, the rating
  and the review time, so a review can be rolled back and the schedule can be recomputed later.
- **BR-FSRS-07** All FSRS calculations run on the backend; `now` comes from the server clock.
- **BR-FSRS-08** A card is **due** when `due_at <= now`.

## 8. Card selection

Inputs: mode (`all` | `current_pdf`), direction (`ru_en` | `en_ru` | `mixed`), size N ∈ {10, 20, 30, 50}
(default 20), current PDF fingerprint (for `current_pdf`), `now`.

- **BR-SEL-01** Eligible cards: cards of `active` user words with at least one active practice translation,
  in the requested direction(s).
- **BR-SEL-02** Buckets in priority order:
  1. **New** – never reviewed (FSRS state New). Order: oldest word first (`created_at` ascending).
  2. **Due** – `due_at <= now`. Order: lowest current retrievability first (most at risk), then oldest `due_at`.
  3. **Other** – not yet due. Order: earliest `due_at` first.
- **BR-SEL-03** **New-card cap (PENDING APPROVAL)**: when Due cards exist, New cards fill at most
  **50 %** of N; the remainder goes to Due, then Other; if there are not enough Due cards, unused slots
  go back to New. Without approval, the plain order New → Due → Other applies.
- **BR-SEL-04** `current_pdf` mode: first apply BR-SEL-02/03 to cards whose word has an occurrence in the
  current PDF; then fill remaining slots from all other eligible cards with the same rules. Occurrence order
  in the PDF is never used.
- **BR-SEL-05** A user word appears **at most once** per session (whichever direction).
- **BR-SEL-06** `mixed` direction: for each word choose one card: the card in the higher-priority bucket;
  if equal, the one with lower retrievability; if both New, alternate by word (deterministic by word id parity),
  so mixed sessions are roughly half RU→EN and half EN→RU.
- **BR-SEL-07** If fewer than N eligible cards exist, the session has all of them (minimum 1). If none,
  the session cannot start and the UI explains why (no words / all need translation / all suspended).
- **BR-SEL-08** The main-round order is the selection order with New cards interleaved evenly between
  review cards (so the session does not start with a block of only new words).

## 9. Session management and retry round

- **BR-SES-01** A session has a fixed main round of the selected cards (max 50 unique words).
- **BR-SES-02** Main round: each card is asked once. A **failed** answer (`incorrect`, `dont_know`) applies
  FSRS Again (BR-FSRS-04) and puts the card into the retry queue. Successful answers finish the card.
- **BR-SES-03** Retry round starts after the main round. The retry queue contains each failed card
  **once**, in the order they failed. A card answered incorrectly in the retry round goes to the **end** of
  the retry queue again (it is never present twice in the queue at the same time).
- **BR-SES-04** A retry item is finished when answered successfully (`correct`, `correct_form`, `typo`,
  `alternative`). Retry attempts never change FSRS state; all of them are stored as attempts with `round = retry`.
- **BR-SES-05** The session is **completed** when every main item is answered and the retry queue is empty.
- **BR-SES-06** The user may end a session early. It becomes `abandoned`; FSRS updates already made stay;
  unanswered items are left unanswered (no penalty).
- **BR-SES-07** Only one session can be `active` at a time. Opening the practice screen with an active
  session offers "Continue" or "End and start new". Sessions survive page reloads (state is server-side).
- **BR-SES-08** Each attempt submission carries a client-generated id; resubmitting the same id is idempotent.
- **BR-SES-09** Speech recognition retries (re-record before confirming) are not attempts and are not stored as
  attempts; the number of recordings before confirmation is stored on the attempt as metadata.

## 10. Statistics

Statistics are computed from stored data on request; derived numbers are not stored.

- **BR-STAT-01** Statistics consider `active` words only (suspended and needs-translation words excluded
  from the denominator).
- **BR-STAT-02** A word is **well learned** when its **`ru_en` card** (active-recall direction) satisfies:
  `state = Review` **and** `stability ≥ 21 days` **and** current retrievability `R(now) ≥ 0.90`.
  Rationale: for FSRS-6, stability = days until recall probability falls to 90 %; 21 days is Anki's
  established "mature" threshold; the R condition excludes long-overdue cards that are probably forgotten.
  **PENDING APPROVAL** (choice of `ru_en` card as the reference).
- **BR-STAT-03** Overview shows: total active words, well learned (count and %), learning (reviewed but not
  well learned), new (`ru_en` never reviewed), and **estimated retention** = mean `R(now)` over reviewed
  `ru_en` cards, shown as a percentage.
- **BR-STAT-04** **Most problematic words**: words that are not well learned, ranked by total failed attempts
  (`incorrect` + `dont_know`, both rounds, both directions) descending, then lapses descending, then most
  recent failure. Top 10. Words with zero failures are not listed.
- **BR-STAT-05** Per-word detail shows: status, cards' state/due date/stability, attempt history (date,
  direction, round, answer, outcome, rating), mistakes count, occurrences.
