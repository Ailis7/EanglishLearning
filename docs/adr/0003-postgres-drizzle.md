# ADR-0003: PostgreSQL 18 + Drizzle ORM 0.45 + node-postgres
Status: Accepted (2026-12-11) · Date: 2026-12-11

## Context
Need a normalized schema, migrations, trigram search, and transactions with row locks for session updates.

## Decision
PostgreSQL 18 (official Docker image) with `pg_trgm`; Drizzle ORM 0.45.x + drizzle-kit 0.31.x with
generated, committed SQL migrations; driver `pg` (node-postgres); integer identity keys for personal tables. Normalized `*_norm` columns are computed in the app.

## Alternatives
- PostgreSQL 19.0: released 2026-11-19, too fresh. Revisit after 19.1+.
- Drizzle 1.0 RC: not GA yet; upgrade later deliberately.
- Prisma (8.0 RC on `latest`), Kysely (0.29, pre-1.0): viable; Drizzle chosen for TS-first schema + SQL-like queries + migrations.
- SQLite: simpler, but the owner asked for PostgreSQL and trigram search is better in Postgres.

## Consequences
+ Mature DB, good tooling, easy local Docker. − Docker required; Drizzle 0.x → 1.0 upgrade later.
