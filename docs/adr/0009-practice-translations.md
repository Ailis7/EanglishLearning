# ADR-0009: Practice translations separate from dictionary data
Status: Accepted (2026-12-11) · Date: 2026-12-11

## Context
Dictionary data is imported, replaceable and sometimes incomplete or wrong. Personal learning data must stay stable across
re-imports, and the user must be able to fix translations.

## Decision
When a word is added, its Russian translations are copied into `practice_translation` (origin `dictionary`). The user can
add (`user`), deactivate, and reorder them. Prompts and evaluation use only active practice translations (+ dictionary forms
for morphology). Personal tables never reference dictionary rows by foreign key.

## Alternatives
- Evaluate directly against live dictionary rows: breaks on re-import, no user corrections.
- Store only user-chosen translations: loses "any valid dictionary translation is accepted".

## Consequences
+ Stable, editable learning data; safe re-imports. − Dictionary improvements do not flow into existing words automatically
(a later "refresh translations" action can be added).
