# AGENTS.md — instructions for AI development sessions

Read this file first in every session. Then read the documents relevant to your task
(see "Document map"). These rules apply to the lead agent and to every sub-agent.

## 1. Product context (short)

A **personal, locally run** web application that helps one Russian-speaking user build an
**active English vocabulary**:

read a PDF → select an unknown word/expression → see Russian translations from a **local**
dictionary → save it → practise it with **voice flashcards** (RU→EN is the priority) →
answers are evaluated automatically and scheduled with **FSRS** → see simple progress stats.

Not a SaaS. One user. No accounts. Runs on the user's computer (Docker Compose + Node).
Full context: `PROJECT_CONTEXT.md`. Full behaviour: `PRODUCT_SPEC.md` and `BUSINESS_RULES.md`.

## 2. Document map

| Document | Use it for |
|---|---|
| `PROJECT_CONTEXT.md` | Why the app exists, who it is for, constraints |
| `PRODUCT_SPEC.md` | Functional requirements, user stories, workflows, MVP scope |
| `BUSINESS_RULES.md` | **Source of truth** for vocabulary, lookup, evaluation, FSRS, selection, sessions, retries, statistics |
| `ARCHITECTURE.md` | Stack, modules, boundaries, data flow |
| `DATABASE.md` | Schema, constraints, indexes, ER diagram |
| `API_SPEC.md` | HTTP contracts, validation, errors |
| `UI_SPEC.md` | Screens, components, interaction flows |
| `IMPLEMENTATION_PLAN.md` | Phases, tasks, acceptance criteria, tests |
| `IMPLEMENTATION_STATUS.md` | Living status: done / in progress / pending / blocked / decisions |
| `docs/adr/` | Architecture Decision Records |
| `docs/research/RESEARCH_NOTES.md` | Verified research results (dictionaries, FSRS, speech, PDF.js, stack) |

If two documents disagree, `BUSINESS_RULES.md` wins for behaviour and the newest accepted ADR
wins for architecture. Fix the disagreement in the same change; never leave it.

## 3. Engineering principles

- Understand the product behaviour before writing code. Behaviour comes from the docs, not from guesses.
- Keep it simple: this is a personal app. No microservices, no cloud infrastructure, no queues,
  no caching layers, no speculative abstractions.
- **Business logic lives in `packages/core`** as pure, framework-free TypeScript (no Fastify, no Vue,
  no database driver imports). Side effects (DB, HTTP, browser APIs) live at the edges.
- Explicit contracts: every HTTP request/response has a Zod schema in `packages/contracts`
  shared by server and web.
- Database changes only through Drizzle migrations committed to the repo. Never edit an applied migration.
- Replaceable edges only where a real limitation justifies it: speech recognition/synthesis
  (Web Speech API → possible Whisper.cpp later) and dictionary sources (importers).
- Dictionary data is **never** committed to Git (size + CC BY-SA licence). Importers download it.
- The PDF file is **never** sent to or stored by the server.
- No paid services, subscriptions, paid APIs or cost-incurring dependencies without explicit approval.
- The app must run offline except for: (a) Web Speech recognition in cloud mode (documented),
  (b) dictionary import downloads.

## 4. Coding conventions

- TypeScript `strict: true` everywhere; no `any` without a comment explaining why.
- ESM modules. Node 24 LTS (`>=24.15 <25`). pnpm workspaces.
- Naming: `camelCase` for variables/functions, `PascalCase` for types/components, `snake_case` for
  database tables and columns, `kebab-case` for file names except Vue components (`PascalCase.vue`).
- Domain functions are pure and take `now: Date` as a parameter (no hidden `new Date()` in core).
- Errors: domain functions return typed results for expected outcomes; throw only for bugs.
  HTTP errors use the problem+json format in `API_SPEC.md`.
- Formatting/linting: Prettier + ESLint (flat config). Run `pnpm lint` and `pnpm typecheck` before committing.
- Comments explain *why*, not *what*. Reference the rule id from `BUSINESS_RULES.md` (e.g. `// BR-EVAL-04`)
  where code implements a business rule.
- Commits: small, focused, imperative subject line (e.g. `core: add typo threshold table`).

## 5. Decision-making rules

1. **Implementation details** (internal structure, naming, small optimisations): decide yourself.
2. **Minor improvements** (clear value, low risk, reversible, no MVP expansion, no contradiction):
   do them and record them in `IMPLEMENTATION_STATUS.md` → "Decisions log".
3. **Product or architectural changes**: do not make silently. Write the problem, proposal,
   alternatives, pros/cons, cost and risks, and ask the owner for approval. Record the outcome in an ADR.

Never change an agreed business rule silently. If code and `BUSINESS_RULES.md` disagree, stop and ask.

## 6. Sub-agent orchestration

- The lead agent owns the result, including all delegated work.
- Delegate only work that benefits from independent expertise or parallelism (research, independent
  review, clearly separated implementation slices). Do not delegate trivial tasks.
- Each sub-agent gets: goal, relevant documents, constraints (this file), exact deliverable, and the
  files it may change. Two agents never edit the same file at the same time.
- Sub-agents must not change product behaviour or architecture; they propose, the lead decides.
- Verify sub-agent output: read the code, run the tests, check claims against primary sources.
- Typical roles: Product Analyst, Solution Architect, Database Engineer, Backend Engineer, Frontend
  Engineer, Learning Systems Specialist, Data Researcher, QA Engineer, Code Reviewer.
- Every phase ends with an independent review by a sub-agent that did not write the code.

## 7. Testing requirements

Testing starts in Phase 1 and is part of every task's definition of done.

- **Unit (Vitest)**: all of `packages/core` (answer evaluation, normalization, typo detection,
  FSRS adapter, card selection, session state machine, statistics). Target ≥ 90 % line coverage in core.
- **Integration (Vitest + real PostgreSQL in Docker)**: repositories, importers (on small fixture
  files), API routes via `fastify.inject()`.
- **E2E (Playwright, Chrome)**: PDF reading → add word; voice training with the **fake speech
  recognizer**; incorrect answer → retry round; session completion; statistics update.
- Tests use fixtures, never the full dictionary dump. Time is injected (`now` in core; the server `Clock` provider,
  set via `/api/test/clock` in integration/e2e), never the real clock. FSRS fuzz is disabled in tests except one bounds test.
- Rules that depend on an open decision ([Dn] in `BUSINESS_RULES.md`) are not implemented before the owner decides.
- A feature is not done because it worked once manually. It is done when its tests pass, its
  acceptance criteria in `IMPLEMENTATION_PLAN.md` are met, and docs are updated.
- After a failing run, re-run only the failing tests while fixing; run the full suite before marking done.

## 8. Documentation maintenance

- Keep docs synchronized with code in the same change (PR/commit).
- Update `IMPLEMENTATION_STATUS.md` after each phase or significant milestone.
- New significant architectural decision → new ADR in `docs/adr/` (`NNNN-title.md`, status
  Proposed/Accepted/Superseded). Never rewrite an accepted ADR; supersede it.
- Never mark incomplete or unverified work as complete. Unknowns are marked **OPEN**.

## 9. MVP scope restrictions (do NOT build)

User accounts · cloud sync · multi-user · persistent PDF library or reading history · OCR / scanned
PDFs · mobile apps · paid dictionary or speech APIs · complex gamification · social features ·
analytics dashboards beyond the two agreed metrics · AI-generated lessons/exercises.
Keep extension points (speech adapter, importer interface, reading-session table) but do not build
speculative features.

## 10. Before each phase

Read this file, the phase in `IMPLEMENTATION_PLAN.md`, and `IMPLEMENTATION_STATUS.md`.
State the phase objective and expected outcome briefly before starting. Work autonomously within the
approved scope; ask only when an ambiguity materially affects behaviour, architecture, security or data integrity.
