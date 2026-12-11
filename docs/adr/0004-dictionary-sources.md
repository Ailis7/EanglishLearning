# ADR-0004: Dictionary sources, licensing and import
Status: Accepted (2026-12-11) · Date: 2026-12-11

## Context
Need free, local EN→RU translations plus definitions, POS, IPA, examples and inflected forms. Tests (Research notes §1–2):
the old hand-made FreeDict eng-rus (GPL) has only 1,693 headwords; the current FreeDict eng-rus (2026.12.07) is a WikDict
export of Wiktionary (64,670 headwords, CC BY-SA 4.0) without forms/examples; Kaikki (Wiktextract) English has senses,
examples, IPA, forms and the same Wiktionary Russian translations.

## Decision
- Primary: **Kaikki English JSONL** (entries, senses, examples, IPA, forms/form_of, Russian translations).
- Secondary: **FreeDict eng-rus (WikDict) TEI** — merged translations, deduplicated by normalized text.
- **Kaikki Russian** — only form→lemma mappings and verb aspect pairs, for evaluating inflected Russian answers (D7).
- **Spelling variants and misspellings** (Kaikki `alt_of`, tags) are imported as form links; real-word lexicons for
  English and Russian are derived for the evaluation guard.
- The importer always rebuilds the whole dictionary in a fixed order (staging tables + rename swap).
- Data is downloaded by the import CLI and **never committed**; source/version/licence/attribution stored and shown.
- Personal data links to the dictionary by normalized headword only (no FKs), so re-import is safe.

## Licensing
All three are Wiktionary-derived: CC BY-SA 4.0 (Wiktionary also GFDL). Personal local use is fine; attribution is shown
on the About page. If the database or exports are ever redistributed, they must carry attribution and the same licence.
Wiktextract code is MIT. No paid API.

## Consequences
+ Rich, free data; reproducible imports. − Large download (3.4 GB English JSONL); translation gaps per sense
(mitigated by editable translations); import time to be measured.
