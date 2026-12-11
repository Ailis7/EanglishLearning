# ADR-0002: Nuxt 4 in SPA mode
Status: Proposed (changes the proposed "Nuxt 3") · Date: 2026-12-11

## Context
The kickoff proposed Nuxt 3. Nuxt 3 reached end of life on 2026-07-31 (nuxt.com migration page); Nuxt 4.7.1 is
current. PDF.js and the Web Speech API are browser-only; the app is local and single-user, so SSR brings no benefit.

## Decision
Use Nuxt 4 with `ssr: false` (SPA). Production build: `nuxi generate` → static files served by Fastify with an SPA fallback.

## Alternatives
- Nuxt 3: end of life, no security fixes — rejected.
- Nuxt 4 with SSR + `<ClientOnly>`: works, but more complexity (hydration, server bundle must avoid pdfjs) for no gain.
- Plain Vue 3 + Vite + Vue Router: slightly simpler (no Nitro, no `nuxi generate`, no dev-proxy quirks) and a fully
  valid choice. Nuxt is kept because the owner proposed it and it brings file routing, auto-imports and ready modules
  (color-mode, test-utils). The owner may choose Vite instead at approval time; the rest of the architecture is unaffected.

## Consequences
+ No SSR pitfalls with pdfjs-dist/speech; simpler mental model.
− No server rendering (irrelevant for this app). Requires Node 22.22+/24.
