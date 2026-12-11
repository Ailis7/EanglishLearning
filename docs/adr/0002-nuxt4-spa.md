# ADR-0002: Nuxt 4 in SPA mode
Status: Proposed (changes the proposed "Nuxt 3") · Date: 2026-12-11

## Context
The kickoff proposed Nuxt 3. Nuxt 3 reached end of life on 2026-07-31 (nuxt.com migration page); Nuxt 4.7.1 is
current. PDF.js and the Web Speech API are browser-only; the app is local and single-user, so SSR brings no benefit.

## Decision
Use Nuxt 4 with `ssr: false` (SPA). Production build is static files served by Fastify.

## Alternatives
- Nuxt 3: end of life, no security fixes — rejected.
- Nuxt 4 with SSR + `<ClientOnly>`: works, but more complexity (hydration, server bundle must avoid pdfjs) for no gain.
- Plain Vue 3 + Vite: lighter, but loses Nuxt routing/auto-imports conventions requested by the owner.

## Consequences
+ No SSR pitfalls with pdfjs-dist/speech; simpler mental model.
− No server rendering (irrelevant for this app). Requires Node 22.22+/24.
