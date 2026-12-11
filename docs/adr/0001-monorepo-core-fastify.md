# ADR-0001: Monorepo with framework-free core and Fastify API
Status: Accepted (2026-12-11) · Date: 2026-12-11

## Context
Learning logic (evaluation, FSRS, selection, sessions) is the most critical and most tested part. The owner asked for
separation of frontend, backend, business logic and infrastructure, and proposed Fastify. Nuxt also offers built-in
server routes (Nitro).

## Decision
pnpm workspace: `apps/web` (Nuxt), `apps/server` (Fastify 5), `packages/core` (pure TS domain), `packages/contracts`
(Zod), `packages/db` (Drizzle), `packages/dictionary-import` (CLI). Business rules live only in `packages/core`.

## Alternatives
- Nuxt server routes (Nitro): one process, no proxy; but ties handlers to h3/Nitro (v2→v3 transition) and needs
  `@nuxt/test-utils` for route tests. Viable fallback: handlers are thin, so switching costs little.
- Single package: simpler at first, but blurs boundaries and complicates testing.

## Consequences
+ Core testable in isolation, fast unit tests; contracts shared; replaceable HTTP layer.
− Two processes in development (Nuxt dev server proxies `/api`); a little more setup.
