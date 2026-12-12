# UI specification

Status: **Accepted** (2026-12-11). Desktop-first (≥ 1024 px), Chrome/Edge. Light and dark themes. Interface language:
English UI labels with Russian content (D6).

## 1. Navigation

Top bar (always visible): **Reader** · **Vocabulary** · **Practice** · **Statistics** · **Settings**, plus a
"due today" badge on Practice and a theme toggle. About/Attribution is linked from Settings and the footer.

Routes: `/` (Reader), `/vocabulary`, `/vocabulary/:id`, `/practice`, `/practice/session/:id`,
`/practice/session/:id/summary`, `/stats`, `/settings`, `/about`.

The open PDF stays loaded in memory while navigating to other screens and back (kept in a store), so the user
can switch Reader ↔ Practice without re-opening the file. After a page reload the file must be reopened (no PDF
storage), but the **current PDF** (reading session id in `sessionStorage`) is kept, so "Current PDF" practice mode still
works; the Reader shows "Reopen book.pdf to continue reading". "Close PDF" clears it (BR-OCC-04).

## 2. Reader (`/`)

- Empty state: drop zone + "Open PDF" button; note "The file stays on your computer".
- Toolbar: file name, page `n / N` with input (Enter jumps), zoom − / + / fit width, "Practice this PDF" button
  (starts Practice with mode Current PDF), words-from-this-PDF counter (links to the Vocabulary list filtered to the
  current PDF), "Open another", "Close PDF".
- Pages render lazily (canvas + text layer); continuous vertical scroll.
- Pages without a text layer show a per-page notice; if none of the first 5 pages has text, a banner says "This PDF has
  no selectable text. Scanned PDFs (OCR) are not supported." Password-protected PDFs ask for the password locally;
  invalid files show "Can't open this file".
- **Selection**: double-click selects a word; mouse drag selects an expression. On mouseup with a non-empty selection the
  compact popup opens next to it; client pre-checks (BR-DICT-02) show "Nothing to look up", "Not an English word" or
  "Selection too long" inside the popup without a server call. Esc or click outside closes it.

### Translation popup — compact
```
┌───────────────────────────────────────┐
│ consider  /kənˈsɪd.ə/  🔊   [verb]      │
│ рассматривать, обдумывать, считать      │
│ (from "considered")                     │
│ [+ Add]  [More ▾]        ● In vocabulary│
└───────────────────────────────────────┘
```
- Shows headword, IPA (if any), play button (speech synthesis), and one line per part of speech (max 3 lines, up to
  3 translations each), so e.g. `claim` shows both noun and verb meanings.
- When the selection is an inflected form, shows "(from "considered")" and a toggle to save the form itself if it has its own entry.
- `+ Add` → "Added ✓" or "Already in vocabulary — occurrence saved" (status chip: new / learning / well learned;
  "suspended" with a Re-activate link). For words saved earlier but not in the dictionary, their own translations are shown.
- Keyboard: `A` add, `E` expand, `P` play, `Esc` close.

### Translation popup — expanded
- Sections per part of speech with checkboxes (which parts of speech to save, default all); each sense: number, English
  definition, tags, Russian translations, up to 2 examples. A headword switch ("consider" / "considered (adj)") when the
  selection is an inflected form with its own entry. "Not in dictionary" state: suggestions list + "Save with my own
  translation" input.
- Max height 60 vh with scroll; width 420 px.

## 3. Vocabulary (`/vocabulary`)

- Search box (English or Russian); filters on two axes: lifecycle (Active · Needs translation · Suspended) and learning
  (New · Learning · Well learned); "From current PDF" toggle (when there is a current PDF); sort select.
- Table/list rows: word, translations preview, learning chip, next review, mistakes, added date.
- "Add word" button → dialog with autocomplete (dictionary suggest), popup-like preview, optional own translation.
- "Load more" (offset paging).

### Word detail (`/vocabulary/:id`)
- Header: word (editable to fix spelling), IPA, play, status chip, actions: Suspend/Re-activate, Reset progress, Delete
  (confirmation dialog stating it is permanent and removes history).
- **Practice translations**: list with checkboxes (active), origin badge (dictionary/mine), add own translation,
  reorder (first three are used in RU→EN prompts).
- **Dictionary**: expanded dictionary view (same component as popup expanded).
- **Contexts**: occurrences with file name, page, sentence (selection highlighted).
- **Learning**: per direction: state, next review, stability, recall probability; attempt history table.

## 4. Practice

### Setup (`/practice`)
- If an active session exists: card "Unfinished session (5/20)" with Continue / End and start new.
- Mode: Entire vocabulary | Current PDF + entire vocabulary (disabled with tooltip if no PDF open).
- Size: 10 · 20 · 30 · 50 (default from settings). Direction: RU→EN · EN→RU · Mixed.
- Info line from `GET /study-sessions/preview`: "12 new · 8 due · 240 eligible" and the reason if a session cannot start
  (e.g. "All words were already reviewed today").
- Speech status line: "Speech: on-device ✓" / "Speech: cloud (audio sent to Google)" / "Speech unavailable — typing mode".
- Start button. Error states from `NO_ELIGIBLE_CARDS` with a link to the vocabulary.

### Session (`/practice/session/:id`)
Layout: progress bar (main n/N, retry badge "Retry 2"), prompt card, answer area, footer actions.

States of the answer area (per card):
1. **Ready** – big mic button "Press Space and say the English word". With "auto-listen on next card" on, Ready is skipped
   and Listening starts automatically (after any pronunciation playback has finished). Buttons: Hint (`H`),
   I don't know (`D`), Type instead (`T`).
2. **Listening** – pulsing mic, live interim transcript; stops automatically at end of speech; `Space` stops manually.
3. **Confirm** – "You said: **consider**" + other alternatives as chips (click to choose).
   Buttons: Confirm (`Enter`), Re-record (`R`), Edit as text (`T`).
   After 3 failed recognitions (`no-speech`, errors) on a card, typing is offered automatically.
4. **Result** – colour-coded banner with icon and text: Correct / Correct form ("considered → consider") / Typo – correct
   spelling highlighted / Incorrect, plus all valid answers, IPA, play button (auto-plays if enabled), context sentence
   from the PDF if any. "Accept my answer" (`A`) after Incorrect or Typo [D9]. Next (`Enter`).
   For an **alternative** answer [D2] the banner says "Correct, but we're looking for another word" and returns to
   Listening for one more try.
   In the retry round a card failed 3 times shows the answer and moves on [D8].
- Prompt RU→EN: up to 3 active translations joined by " / ", part-of-speech label, hint line when used.
- Prompt EN→RU: English word, IPA, play button, part of speech.
- Typing mode: text input with the same confirm → result flow (no recognition step).
- Leaving the page keeps the session (server-side); "End session" in the header asks for confirmation.

### Summary (`/practice/session/:id/summary`)
Counts (cards, correct first time, typos, alternatives, mistakes, retry attempts, failed after 3 retries, skipped),
list of words with outcome and next review, buttons: New session · Back to reader · This session's mistakes (vocabulary
filtered by session).

## 5. Statistics (`/stats`)
- Big number: **well-learned %** with a one-line definition tooltip; counts: well learned / need attention (learning +
  new) / suspended / needs translation; estimated retention %. Empty states: "No words yet", "No reviews yet".
- "Needs attention": top 10 problematic words (word, mistakes, last mistake) → word detail.
- No charts in the MVP.

## 6. Settings (`/settings`)
Sections: Appearance (theme) · Practice (default direction, default size, new cards per day, time zone) · Speech
(prefer on-device + current mode, install language pack button when downloadable, English/Russian recognition locale,
voices with a test button, rate, auto-play, auto-listen) · Reader (default zoom) · Data (backup command hint, dictionary sources and
versions) · Privacy note about cloud speech recognition.

## 7. Speech error messages

| Code | Message | Action |
|---|---|---|
| not-allowed | Microphone access is blocked | Show how to allow; whole session switches to typing |
| no-speech (or empty result) | Didn't hear anything | Retry (counts toward the 3-failure fallback) |
| audio-capture | No microphone found | Whole session switches to typing |
| network | Speech service unreachable | Retry / typing |
| language-not-supported / service-not-allowed | This language isn't available for recognition | Typing |
| unsupported | This browser doesn't support speech recognition | Typing |
| 409 ITEM_NOT_CURRENT | Session updated in another tab | Refetch session state |

## 8. Components (main)

`PdfViewer`, `PdfPage`, `TextLayerSelection`, `TranslationPopup` (compact/expanded), `DictionaryEntryView`,
`AddWordDialog`, `WordList`, `WordDetail`, `TranslationEditor`, `PracticeSetup`, `FlashcardPrompt`,
`VoiceAnswer` (state machine Ready/Listening/Confirm/Result), `TextAnswer`, `ResultBanner`, `SessionSummary`,
`StatsOverview`, `ProblemWords`, `SettingsForm`, `ThemeToggle`, `PlayButton`.

## 9. Accessibility and keyboard
- Every action on the practice screen has a key; focus is managed per state; `aria-live` for results.
- Colour is never the only signal (icons + text).
