# English Learning (personal)

Personal, locally run app for building an active English vocabulary: PDF reader with a local EN→RU dictionary,
personal vocabulary, voice flashcards (Web Speech API) and FSRS spaced repetition.

**Status:** Phase 1 (foundation, settings API, speech spike). See `IMPLEMENTATION_STATUS.md`.

Start here: [AGENTS.md](AGENTS.md) · [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) · [PRODUCT_SPEC.md](PRODUCT_SPEC.md) ·
[BUSINESS_RULES.md](BUSINESS_RULES.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [DATABASE.md](DATABASE.md) ·
[API_SPEC.md](API_SPEC.md) · [UI_SPEC.md](UI_SPEC.md) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) ·
[docs/adr](docs/adr/README.md) · [docs/research](docs/research/RESEARCH_NOTES.md)

Dictionary data: Wiktionary contributors via Kaikki/Wiktextract and FreeDict/WikDict, CC BY-SA 4.0. Data is downloaded by
the import tool and is not part of this repository.

## Requirements

- Node.js 26 LTS (`.nvmrc`), pnpm 12 (`corepack` not required; install pnpm globally)
- Docker Desktop (PostgreSQL 18 runs in a container, bound to 127.0.0.1 only)
- Chrome or Edge (voice features use the browser's Web Speech API)

## Setup (Windows PowerShell, macOS or Linux)

```sh
git clone https://github.com/Ailis7/EanglishLearning.git
cd EanglishLearning
pnpm install
pnpm db:up          # starts PostgreSQL on 127.0.0.1:5432 (data in the Docker volume "pgdata")
```

Optional: copy `.env.example` to `.env` to change ports or the database URL. Defaults work without it.

## Run

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the database, the API (http://127.0.0.1:3001) and the web app with hot reload: **http://localhost:3000** |
| `pnpm build` then `pnpm start` | Production build served by the API server alone: **http://localhost:3001** |
| `pnpm db:up` / `docker compose stop` | Start / stop the database |

Speech check page (Phase 1 spike): http://localhost:3000/dev/speech (with `pnpm dev`).

## Tests

| Command | What it runs |
|---|---|
| `pnpm verify` | Prettier check, ESLint, typecheck, unit tests with coverage gate, integration tests |
| `pnpm test:unit` | Unit tests (no database) |
| `pnpm test:integration` | API tests against a throw-away PostgreSQL on 127.0.0.1:5433 (`postgres-test`, in memory) |
| `pnpm test:e2e` | Builds the app and runs the Playwright smoke tests in Chromium |
| `pnpm test:e2e:edge` | The same, plus Microsoft Edge |

E2E tests use the installed Google Chrome (and Edge for `test:e2e:edge`); no extra browser download is needed.
CI (GitHub Actions) runs the same checks as `pnpm verify` on every push to `main` and on pull requests.
