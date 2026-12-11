# ADR-0005: FSRS via ts-fsrs (FSRS-6), one review per card per session
Status: Accepted (2026-12-11) · Date: 2026-12-11

## Context
FSRS must be used via a maintained library. Incorrect cards are retried in the same session and retries must not inflate
scheduling. ts-fsrs 6.0 (Oct 2026) made FSRS-7 default and requires Node ≥ 24; FSRS-7 stability no longer means
"days to 90 % recall".

## Decision
- `ts-fsrs` 6.x, `await DefaultScheduler({ version: 'FSRS-6', desiredRetention: 0.9, learningSteps: [], relearningSteps: [],
  enableShortTerm: true, enableFuzz: true, maximumInterval: 36500 })`, created once at server start, wrapped by
  `packages/core/scheduling`. With empty steps every reviewed card is in state Review (verified: New → Again 1 d /
  Hard 2 d / Good 3 d). `schedule_status` must be persisted (ts-fsrs 6 requires it).
- Ratings: Again / Hard / Good only (BR-FSRS-03).
- Exactly **one** `review()` per card per **local day**: once per session item (first main-round answer, or the
  re-ask after an `alternative`), and cards reviewed earlier today are not selected again. Retry attempts are stored with
  `round = retry` and never sent to FSRS. Review log stores the pre-review snapshot (rollback, replay).
- Card `id` is the ts-fsrs `cardId` (stable fuzz seed). FSRS runs server-side only.

## Alternatives
- Feed retries to FSRS: measured interval inflation (Research notes §3) — rejected.
- Keep learning steps (1m/10m): duplicates the app's retry round and keeps cards "due in 10 minutes" — rejected.
- FSRS-7: newest, but changes the meaning of stability and is weeks old — later migration via replay.
- femto-fsrs / fsrs.js / custom implementation — rejected (minimal / abandoned / risky).

## Consequences
+ Clean, explainable schedule; well-learned threshold is meaningful. − Node ≥ 24 required (we use 26 LTS); v6 API is new (isolated in adapter).
