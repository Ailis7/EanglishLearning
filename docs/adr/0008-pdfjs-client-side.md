# ADR-0008: PDF.js with a custom text-layer renderer; the PDF stays client-side
Status: Accepted (2026-12-11) · Date: 2026-12-11

## Context
Core feature: select text and capture page + sentence. PDFs must not be stored. Wrapper components hide the text-item data
needed for robust sentence extraction.

## Decision
Use `pdfjs-dist` 6.5.x directly (pinned exact; worker version must match) in client-only components. Render canvas +
`TextLayer` per page lazily; build a per-page text map from `textContentItemsStr` for selection reconstruction, hyphen
joining and sentence detection (`Intl.Segmenter`). Load files with `file.arrayBuffer()`; only fingerprint, file name and
page count go to the server.

## Alternatives
- `vue-pdf-embed`, `@tato30/vue-pdf`: faster start, less control (fallback if time is short).
- PDF.js viewer in an iframe: full features but awkward selection handling across the iframe.

## Consequences
+ Full control over the capture workflow; privacy. − More own code (text map, lazy rendering); requires Chrome/Edge 147+.
