# ADR-0006: One card per (word, direction); RU→EN is the reference for statistics
Status: Proposed (owner decision D3/D4) · Date: 2026-12-11

## Context
Recognising a word (EN→RU) is much easier than producing it (RU→EN). One FSRS state fed by both skills would overestimate
active recall. There is a mixed mode.

## Decision
Each user word has two cards (`ru_en`, `en_ru`), created when the word is added. A word appears at most once per
session; in mixed mode one direction per word is chosen, preferring a Due card over a New one (BR-SEL-03). "Well learned" (stability ≥ 21 d and R ≥ 0.80) and estimated retention use the
`ru_en` card.

## Alternatives
- One state per word: simpler, fewer reviews, but mixes two skills and biases RU→EN predictions.
- Create `en_ru` lazily: saves rows but complicates selection; rows are cheap.

## Consequences
+ Honest active-recall statistics. − Using both directions means more reviews; words practised only EN→RU never become
"well learned" (by design, since active recall is the goal).
