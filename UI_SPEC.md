# UI specification

Status: **Proposed**. Desktop-first (≥ 1024 px), Chrome/Edge. Light and dark themes. Interface language:
**Russian UI labels are OPEN** (default proposal: English UI with Russian content; see Open decisions).

## 1. Navigation

Top bar (always visible): **Reader** · **Vocabulary** · **Practice** · **Statistics** · **Settings**, plus a
"due today" badge on Practice and a theme toggle. About/Attribution is linked from Settings and the footer.

Routes: `/` (Reader), `/vocabulary`, `/vocabulary/:id`, `/practice`, `/practice/session/:id`,
`/practice/session/:id/summary`, `/stats`, `/settings`, `/about`.

The open PDF stays loaded in memory while navigating to other screens and back (kept in a store), so the user
can switch Reader ↔ Practice without re-opening the file. It is lost on page reload (by design: no PDF storage).

## 2. Reader (`/`)

- Empty state: drop zone + "Open PDF" button; note "The file stays on your computer".
- Toolbar: file name, page `n / N` with input, zoom − / + / fit width, "Practice this PDF" button
  (starts Practice with mode Current PDF), words-from-this-PDF counter.
- Pages render lazily (canvas + text layer); continuous vertical scroll.
- No text layer on the first pages → banner "This PDF has no selectable text. Scanned PDFs (OCR) are not supported."
- **Selection**: double-click selects a word; mouse drag selects an expression. On mouseup with a non-empty
  selection (≤ 8 words), the compact popup opens next to the selection. Esc or click outside closes it.

### Translation popup — compact
```
┌───────────────────────────────────────┐
│ consider  /kənˈsɪd.ə/  🔊   [verb]      │
│ рассматривать, обдумывать, считать      │
│ (from "considered")                     │
│ [+ Add]  [More ▾]        ● In vocabulary│
└───────────────────────────────────────┘
```
- Shows headword, IPA (if any), play button (speech synthesis), first part of speech, up to 4 translations.
- When the selection is an inflected form, shows "(from "considered")" and a toggle to save the form itself if it has its own entry.
- `+ Add` → "Added ✓" or "Already in vocabulary — occurrence saved" (status chip: new / learning / well learned).
- Keyboard: `A` add, `E` expand, `P` play, `Esc` close.

### Translation popup — expanded
- Tabs or sections per part of speech; each sense: number, English definition, tags, Russian translations,
  up to 2 examples. "Not in dictionary" state: suggestions list + "Save with my own translation" input.
- Max height 60 vh with scroll; width 420 px.

## 3. Vocabulary (`/vocabulary`)

- Search box (English or Russian), filter chips: All · New · Learning · Well learned · Needs translation · Suspended,
  "From current PDF" toggle (when a PDF is open), sort select.
- Table/list rows: word, translations preview, learning chip, next review, mistakes, added date.
- "Add word" button → dialog with autocomplete (dictionary suggest), popup-like preview, optional own translation.
- Infinite scroll / "Load more".

### Word detail (`/vocabulary/:id`)
- Header: word, IPA, play, status chip, actions: Suspend/Re-activate, Reset progress, Delete (confirmation dialog
  stating it is permanent and removes history).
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
- Info line: "12 new · 8 due · 240 total eligible".
- Speech status line: "Speech: on-device ✓" / "Speech: cloud (audio sent to Google)" / "Speech unavailable — typing mode".
- Start button. Error states from `NO_ELIGIBLE_CARDS` with a link to the vocabulary.

### Session (`/practice/session/:id`)
Layout: progress bar (main n/N, retry badge "Retry 2"), prompt card, answer area, footer actions.

States of the answer area (per card):
1. **Ready** – big mic button "Press Space and say the English word". Buttons: Hint (`H`), I don't know (`D`), Type instead (`T`).
2. **Listening** – pulsing mic, live interim transcript, Stop (`Space`).
3. **Confirm** – "You said: **consider**" + other alternatives as chips (click to choose).
   Buttons: Confirm (`Enter`), Re-record (`R`), Edit as text (`T`).
   After 3 failed recognitions (`no-speech`, errors) on a card, typing is offered automatically.
4. **Result** – colour-coded banner: Correct (green) / Typo – correct spelling shown (amber) /
   Alternative – "Also right; we were looking for *consider*" (blue) / Incorrect (red), plus all valid answers,
   IPA, play button (auto-plays if enabled), context sentence from the PDF if any. Next (`Enter`).
- Prompt RU→EN: up to 3 active translations joined by " / ", part-of-speech label, hint line when used.
- Prompt EN→RU: English word, IPA, play button, part of speech.
- Typing mode: text input with the same confirm → result flow (no recognition step).
- Leaving the page keeps the session (server-side); "End session" in the header asks for confirmation.

### Summary (`/practice/session/:id/summary`)
Counts (correct first time, typos, alternatives, mistakes, retry attempts), list of words with outcome and next
review, buttons: New session · Back to reader · Review mistakes in vocabulary.

## 5. Statistics (`/stats`)
- Big number: **well-learned %** with a one-line definition tooltip; three counts: well learned / learning / new;
  estimated retention %.
- "Needs attention": top 10 problematic words (word, mistakes, last mistake) → word detail.
- No charts in the MVP.

## 6. Settings (`/settings`)
Sections: Appearance (theme) · Practice (default direction, default size) · Speech (prefer on-device, install
language pack button when downloadable, English/Russian recognition locale, voices with test buttons, rate,
auto-play) · Reader (default zoom, popup on double-click) · Data (backup command hint, dictionary sources and
versions) · Privacy note about cloud speech recognition.

## 7. Speech error messages

| Code | Message | Action |
|---|---|---|
| not-allowed | Microphone access is blocked | Show how to allow; switch to typing |
| no-speech | Didn't hear anything | Retry |
| audio-capture | No microphone found | Typing |
| network | Speech service unreachable | Retry / typing |
| language-not-supported / service-not-allowed | This language isn't available for recognition | Typing |
| unsupported | This browser doesn't support speech recognition | Typing |

## 8. Components (main)

`PdfViewer`, `PdfPage`, `TextLayerSelection`, `TranslationPopup` (compact/expanded), `DictionaryEntryView`,
`AddWordDialog`, `WordList`, `WordDetail`, `TranslationEditor`, `PracticeSetup`, `FlashcardPrompt`,
`VoiceAnswer` (state machine Ready/Listening/Confirm/Result), `TextAnswer`, `ResultBanner`, `SessionSummary`,
`StatsOverview`, `ProblemWords`, `SettingsForm`, `ThemeToggle`, `PlayButton`.

## 9. Accessibility and keyboard
- Every action on the practice screen has a key; focus is managed per state; `aria-live` for results.
- Colour is never the only signal (icons + text).
