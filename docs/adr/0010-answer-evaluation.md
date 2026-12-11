# ADR-0010: Rule-based, pure answer evaluation
Status: Accepted (2026-12-11) · Date: 2026-12-11

## Context
Answers must be judged consistently: case/punctuation-insensitive, multiple valid translations, typo detection without
accepting unrelated words, word forms in both languages. Must be well tested.

## Decision
`packages/core/evaluation` is pure. Accepted variants are frozen on the session item; dictionary facts about the answer
(lemmas, spelling variants, lexicon membership, alternative headwords) are fetched by the service in one batched query
(`requiredFacts` → query → `evaluateAnswer(item, answer, facts)`). Normalization BR-NORM; outcomes and order BR-EVAL-03; Damerau–Levenshtein (OSA) with a length-based
threshold (0/1/2) per word; real-word guard per word with filtered lexicons; translation parsing (lists,
placeholders, parentheses); spelling variants; Russian aspect pairs; an "Accept my answer" override with FSRS rollback (D9). No ML, no external calls.

## Alternatives
- Pure Levenshtein ratio threshold: accepts unrelated short words (`clam`/`claim`).
- Phonetic matching (Metaphone): helps spoken errors, but recognition errors are already handled by user confirmation.
- LLM grading: costs money / external dependency — out of scope.

## Consequences
+ Deterministic, explainable, fully unit-testable. − Some valid synonyms not in data will be rejected (mitigated by editable
translations and the alternative outcome).
