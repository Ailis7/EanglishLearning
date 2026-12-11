# Product specification (MVP)

Behavioural details and exact rules are in `BUSINESS_RULES.md` (rule ids `BR-…` are referenced below).
Screens and interactions are in `UI_SPEC.md`.

## 1. Goal

Help one Russian-speaking learner turn words met while reading English PDFs into **actively usable
vocabulary**, using spoken recall practice scheduled by FSRS.

## 2. Users

Single user, no accounts. Uses a desktop computer with a microphone, current Chrome or Edge.

## 3. Feature list and user stories

### F1. PDF reader
- US-1.1 As a learner I open a PDF from my computer and read it page by page with adjustable zoom.
- US-1.2 I double-click a word or drag-select an expression; a compact popup with Russian translations appears next to the selection.
- US-1.3 I expand the popup to see parts of speech, English definitions, IPA, examples, and play pronunciation.
- US-1.4 I add the word with one click; if it already exists, the app tells me and records the new occurrence.
- US-1.5 I see in the popup whether the word is already in my vocabulary and its learning status.
- US-1.6 I can save an expression that is not in the dictionary, entering my own translation.
- US-1.7 In the expanded popup I choose which headword (lemma or exact form) and which parts of speech to save.

Requirements:
- Only PDFs with a text layer; scanned PDFs show "This PDF has no selectable text (OCR is not supported)".
- The PDF file never leaves the browser; only its metadata (file name, fingerprint, page count, size) and the
  selected text / context sentence of saved words are sent to the local server (BR-OCC-01/03).
- Supported selections: single words, phrasal verbs, idioms, fixed expressions, multi-word items up to 8 words (BR-DICT-04).
- On add, the app stores original form, page, context sentence, reading session, offsets (BR-OCC-01).
- No duplicates (BR-VOC-01/02).
- Popup shows: translations, definitions, parts of speech, IPA (if available), examples (if available),
  pronunciation playback (browser speech synthesis), multiple senses.

### F2. Dictionary
- Local database built from free, open data: **Kaikki/Wiktextract English** (primary: senses, definitions,
  examples, IPA, forms, Russian translations) and **FreeDict eng-rus (WikDict)** (secondary Russian translations),
  plus a **Russian form table** from Kaikki Russian data for evaluating inflected Russian answers.
- Import is a command-line step run once (and again to update); data is downloaded, not committed.
- Attribution page lists sources, versions and licences.
- Lookup handles inflected forms, spelling variants and multi-word expressions (BR-DICT-03).

### F3. Personal vocabulary
- US-3.1 I see all saved words with translation, status and next review.
- US-3.2 I search (English or Russian) and filter by status (new / learning / well learned / suspended /
  needs translation) and by "from current PDF".
- US-3.3 I open a word to see dictionary info, my practice translations, contexts where I met it, cards and attempt history.
- US-3.4 I add words manually (with dictionary lookup and autocomplete).
- US-3.5 I edit practice translations: add my own, deactivate wrong ones (BR-VOC-05).
- US-3.6 I suspend a word (remove from active learning) or delete it permanently after confirmation (BR-VOC-07).
- US-3.7 I reset a word's progress (BR-VOC-08) and fix the spelling of a word (BR-VOC-11).

### F4. Voice flashcards
- US-4.1 RU→EN: I see Russian translation(s) (up to 3 active translations of the word with part of speech),
  press a button (or Space), say the English word, see the recognised text, confirm or re-record, and get the result.
- US-4.2 EN→RU: I see the English word (and can play it), say the Russian translation, confirm, get the result.
- US-4.3 If speech recognition is unavailable, denied, unsupported, or fails 3 times in a row on a card, I can type instead.
  I can also switch to typing at any time. Microphone denied / no microphone switches the whole session to typing.
- US-4.3a Recording stops automatically at the end of speech; after "Next" the microphone starts listening for the next
  card automatically (setting), so one card normally needs: speak → Enter (confirm) → Enter (next).
- US-4.4 I can ask for a hint (BR-HINT-01) or press "I don't know".
- US-4.5 After each answer I see: correct / correct form / typo (with correct spelling) / incorrect, all valid
  answers, the context sentence where I met the word, and I can play the pronunciation.
- US-4.6 If I gave a different valid English word ("alternative"), I am asked once more for the target word [D2].
- US-4.7 If the app rejected an answer I know is right, I press "Accept my answer" [D9].
- Recognition errors are never counted as knowledge errors: only the confirmed answer is evaluated (BR-EVAL-01).
- Recognition language follows the expected answer: `en-US` for RU→EN, `ru-RU` for EN→RU.
- The UI states clearly when recognition uses a cloud service (privacy note).

### F5. Flashcard game
- US-5.1 I choose the mode: **Entire vocabulary** or **Current PDF + entire vocabulary** (available when this browser tab
  has a current PDF — open, or opened before a reload; BR-OCC-04).
- US-5.2 I choose size 10/20/30/50 (default 20 from settings) and direction RU→EN / EN→RU / Mixed.
- US-5.3 Wrong answers come back in a retry round until I answer them correctly (BR-SES-02…05).
- US-5.4 At the end I see a summary: cards, correct first time, typos, alternatives, mistakes, retry attempts,
  failed after 3 retries, skipped, and each word's next review.
- US-5.5 I can leave and continue an unfinished session later (BR-SES-09).

### F6. Learning engine
- FSRS (ts-fsrs, FSRS-6) with Again/Hard/Good mapping (BR-FSRS-03), one scheduling update per card per session.
- Card selection: New → Due → Other, new-card limits per session and per day [D1], PDF prioritisation, unique words,
  no second FSRS review of a card on the same day (BR-SEL-*, BR-FSRS-04).

### F7. Statistics
- Well-learned % of practisable words, counts of well learned / need attention (learning + new), estimated retention,
  plus suspended / needs-translation counts (BR-STAT-01..03).
- Top 10 problematic words (BR-STAT-04).

### F8. Settings
- Theme: light / dark / system.
- Default direction, default session size, new cards per day (default 20), time zone (for "today").
- Speech: prefer on-device recognition (when available), recognition locales (`en-US`/`en-GB`, `ru-RU`),
  auto-play pronunciation after an answer, auto-listen on next card, English and Russian voices, speech rate.
- Reader: default zoom. A PDF has no reflowable font size, so zoom is the "reading font size".
- Settings are stored in the database (single user).

## 4. Core workflows

### W1. Read and capture
Open PDF → reading session created → select text → lookup → popup (compact) → [expand] → Add →
user word created or reused, occurrence stored → popup shows "Added" / "Already in vocabulary" + status.

### W2. Practice
Practice screen → choose mode/size/direction → Start → for each card: prompt → record → recognised text →
confirm (or re-record / type) → evaluation shown → Next → after main round, retry round → summary.

### W3. Review vocabulary
Vocabulary list → search/filter → word detail → edit translations / suspend / delete / reset.

### W4. Progress
Statistics screen → overview metrics → problematic words → open a word.

## 5. MVP scope

In scope: F1–F8 as above, local-only, Chrome/Edge desktop.

Out of scope: accounts, cloud sync, multi-user, PDF library/history, OCR, mobile apps, paid APIs,
gamification, social features, analytics dashboards, charts, AI-generated exercises, Easy rating, response timers,
offline speech recognition engine (only the abstraction is built), Wiktionary audio files (pronunciation
uses browser speech synthesis).

## 6. Non-functional requirements

- Lookup response < 150 ms (p95) on a typical laptop with the full dictionary imported.
- Answer evaluation response < 200 ms (p95).
- Works without internet except cloud speech recognition and dictionary import.
- Data stays on the user's machine; database in a Docker volume; documented backup command (`pg_dump`).
- Accessibility: full keyboard operation of the training screen; readable contrast in both themes.

## 7. Known limitations

- Web Speech recognition in Chrome sends audio to Google, in Edge to Microsoft, unless on-device recognition is
  available (Chrome 139+, language pack download; Russian on-device availability is not confirmed). Edge's cloud
  recognition has had outages in 2026.
- Wiktionary translation tables are incomplete for some senses (e.g. `consider` lacks `думать/полагать`; the
  "have difficulty" sense of `struggle` has no Russian translation). Users can add their own translations.
- Modern `pdfjs-dist` 6.x requires Chrome/Edge 147+.
