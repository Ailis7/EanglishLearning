# ADR-0010: Rule-based, pure answer evaluation
Status: Proposed · Date: 2026-12-11

## Context
Answers must be judged consistently: case/punctuation-insensitive, multiple valid translations, typo detection without
accepting unrelated words, word forms in both languages. Must be well tested.

## Decision
`packages/core/evaluation` is a pure function with injected lookup tables (accepted answers, form→lemma maps, "is a real
word" predicate). Normalization BR-NORM; outcomes and order BR-EVAL-03; Damerau–Levenshtein (OSA) with a length-based
threshold (0/1/2); real-word guard; per-token matching for multi-word answers. No ML, no external calls.

## Alternatives
- Pure Levenshtein ratio threshold: accepts unrelated short words (`clam`/`claim`).
- Phonetic matching (Metaphone): helps spoken errors, but recognition errors are already handled by user confirmation.
- LLM grading: costs money / external dependency — out of scope.

## Consequences
+ Deterministic, explainable, fully unit-testable. − Some valid synonyms not in data will be rejected (mitigated by editable
translations and the alternative outcome).
