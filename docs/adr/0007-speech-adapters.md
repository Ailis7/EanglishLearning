# ADR-0007: Speech adapters over the Web Speech API
Status: Accepted (2026-12-11) · Date: 2026-12-11

## Context
Voice is the primary input. Web Speech API is free and built in, but in Chrome/Edge audio is processed by Google/Microsoft
servers unless on-device recognition (`processLocally`, Chrome 139+) is available; Edge's cloud service had outages.
A local engine (Whisper.cpp) may come later. E2E tests need deterministic speech.

## Decision
Define `SpeechRecognizer` and `SpeechSynthesizer` interfaces in the web app. Implement `WebSpeechRecognizer`
(prefers on-device when available and enabled), `WebSpeechSynthesizer`, and `FakeRecognizer` (tests only). The learning
system receives only the user-confirmed answer, so the recognizer can be swapped without touching evaluation.
The UI always shows whether recognition is on-device or cloud.

## Alternatives
- Local Whisper.cpp now: better privacy, but large setup (model download, local server/WASM) — out of MVP scope.
- Paid cloud STT: not allowed.

## Consequences
+ Zero cost, quick MVP, testable. − Privacy limitation (documented); browser dependency (Chrome and Edge both tested; Edge cloud outages mitigated by typing fallback).
