# Project context

## What it is

A personal web application, run locally, for building an **active English vocabulary**. It
combines a PDF reader with a local English–Russian dictionary, a personal vocabulary, and
**voice-based flashcards** scheduled with the FSRS spaced-repetition algorithm.

## Why it exists

Knowing a word passively (recognising it in a text) is not the same as being able to say it in a
conversation. The owner's main problem is **recalling and producing English words quickly when
speaking**. Translators and word lists do not train this. The app turns words met during real
reading into spoken active-recall practice with long-term scheduling.

## Who it is for

One user: a native Russian speaker learning English for everyday communication, relocation, travel
and work in an international environment. Practical vocabulary matters more than academic
grammar. The user values the **Russian → English spoken** exercise most.

## Core learning workflow

1. Open a PDF with selectable English text (the file stays in the browser).
2. Read; select an unfamiliar word or expression (double-click or drag).
3. A compact popup shows Russian translations from the local dictionary; it can be expanded for
   definitions, parts of speech, IPA, examples and pronunciation.
4. Add the word to the personal vocabulary (duplicates are reused; the context sentence and page are kept).
5. Practise with voice flashcards (RU→EN, EN→RU or mixed); speech is recognised, the user confirms
   the recognised text, the answer is evaluated.
6. FSRS schedules the next repetition; wrong answers are repeated in the same session.
7. See progress: % of well-learned words and the most problematic words.

## Main product goals

- Fast capture: from selection to saved word in 1–2 clicks.
- Active recall by voice, with recognition errors never counted as knowledge errors.
- Trustworthy long-term scheduling (FSRS) and honest, simple statistics.
- Fully local and free: local dictionary, local database, no paid services.

## Important constraints

- Personal use only; single user; no accounts; runs locally (Docker Compose + Node 26 LTS).
- Free, open dictionary data only (Wiktionary-derived: Kaikki/Wiktextract and FreeDict/WikDict,
  CC BY-SA 4.0). Dictionary lookups must not call external services.
- Speech recognition uses the browser Web Speech API. **In Chrome/Edge the audio may be sent to
  Google/Microsoft servers** unless on-device recognition is available. This is a documented limitation.
- Target browsers: current desktop Chrome and Edge (both tested; Edge's cloud speech service has had outages, so typing
  fallback matters there).
- PDFs are not stored; no document library or history in the MVP. Scanned PDFs/OCR are out of scope.
- No paid services or dependencies without explicit approval.
