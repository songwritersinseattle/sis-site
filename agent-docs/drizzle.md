# Drizzle ORM

## Database client

Import `db` from `~/lib/db` — a `drizzle-orm/node-postgres` instance backed by a real Postgres server (RDS in production/staging; any local Postgres install in dev — this repo doesn't provision one).

`DATABASE_URL` is a standard Postgres connection string (`postgres://user:pass@host:port/dbname?sslmode=require`). `app/lib/db/index.ts` holds a small `pg.Pool` (`max: 3`) — kept small deliberately, since each Lambda execution environment holds its own pool and a warm container can live for a while, so a large per-container max risks exhausting the shared RDS instance's connection limit under concurrent invocations.

### Read-only access from routes

Route `loader`s and `action`s get a read-only handle from context instead of importing `db`:

```ts
import { readDbContext } from "~/lib/db-context";

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  // db.select(...), db.query.*, db.$count(...) — no insert/update/delete/transaction
}
```

`ReadDb` (in `app/lib/db/index.ts`) is `Pick<Db, "select" | "selectDistinct" | "query" | "$count">`, so a write from a route fails `tsc`. Writes belong in `*.server.ts` functions that take `dbOrTx: DbOrTx = db`; call them from the route and leave `dbOrTx` at its default (pass `undefined` if later positional arguments are needed). `Db` and `Tx` both satisfy `ReadDb`, so read helpers can accept `ReadDb` and still run inside a caller's transaction. No route module imports `~/lib/db`: oxlint's `no-restricted-imports` (`.oxlintrc.json`, scoped to `app/routes/**`) enforces it, with no allowlist. Import the `ReadDb` type from `~/lib/db-context` when a helper in a route needs to type its `db` parameter. When writing a route test, set `readDbContext` in the test context (see `agent-docs/testing.md`).

### Appending to an ordered list

Anything that appends a row to a list ordered by a `sortOrder` column (category fields and tiers, the three levels of tier fields) reads the highest position and inserts one more. Do that inside `withPgAdvisoryLock(dbOrTx, "<list>:<id>", async (tx) => { ... })` (`@ballast-js/database`): without it, two concurrent appends can read the same highest value and insert the same position, and nothing in the schema stops them. The key names the list, so different lists never wait on each other. Use the same package for any other advisory lock (`lockPgAdvisory(tx, key)` inside a transaction you already have) rather than calling `pg_advisory_*` directly.

### Manual/agent browser verification

`songwriters_in_seattle_development` (your local Postgres database) holds real-ish pulled-from-production data — don't run ad hoc mutations against it just to click through a feature. `yarn dev:playwright` starts the dev server against a separate `songwriters_in_seattle_playwright` database instead (a disposable, migrated-but-empty database meant for exactly this). If it needs re-migrating, run `yarn db:migrate:playwright` first. This is unrelated to the vitest suite, which runs real-database tests against `TEST_DATABASE_URL` (`songwriters_in_seattle_test`) inside a rolled-back transaction per test file (see `agent-docs/testing.md`) and never touches either of the above.

## Repositories

One file per table in `app/lib/repositories/<table>.server.ts`, holding that table's queries and writes (why: `agent-docs/decisions.md`, "Database access").

- **The handle is a required first argument**: `db: ReadDb` for reads, `db: DbOrTx` for writes. A repository imports only types from `~/lib/db`, never the `db` client. A route loader passes `context.get(readDbContext)`; an `app/lib` module passes its own `dbOrTx`.
- **Return rows.** No authorization, input checks, HTTP responses or page shapes. A narrower selection gets its own function (`listCategoryOptions`).
- **A query belongs to the table it starts from** (`from`, `query.<table>`, `insert`, `update`, `delete`). Joins, `with` and subqueries into other tables are fine there, so don't split one query across repositories. All writes to a table are in its file.
- **Name functions for the rows, not the caller**: `find*` (one or `undefined`), `list*`, `insert*`, `update*`, `delete*`.
- **Each repository has a test** in `test/lib/repositories/`, against the test database.

Every table the app queries has one. The `repositories/no-queries-outside` lint rule (`lint/repositories-plugin.js`) keeps it that way: app code outside `app/lib/repositories/` can't call `db`, `dbOrTx` or `tx` to build a query. It goes by those names, so give a database handle one of them.

- **A condition on another table** for a caller's `where` is a repository function named `*Condition` (`userHasAnyRoleCondition`).
- **Callers may build `where` and `orderBy`** from table objects, for a list page's filters.
- **`scripts/` are exempt.** Most are one-off data fixes, whose queries nothing else would use.

## Schema files

- `app/lib/db/schema.ts` — app tables: `eventCategories`, `categoryFields`, `registrationTiers`, `eventSeries`, `seriesScheduleHistory`, `events`, `seriesTierDefaults`, `eventTierSettings`, `registrationRequests`, `registrations`
- `app/lib/db/authSchema.ts` — Better Auth tables: `user`, `session`, `account`, `verification`, plus `userRoles` (a junction table — roles are `ROLES` string values like `"superadmin"`, not a column on `user`)

Both files are re-exported from `app/lib/db/index.ts`, so you can import tables from either the file directly or `~/lib/db`.

## Casing

The client is configured with `casing: "snake_case"` — write camelCase column names in TypeScript and Drizzle maps them to snake_case in the DB automatically.

## Migrations

SQL migration files live in `drizzle/`. Config is in `drizzle.config.ts` (`dialect: "postgresql"`).

```sh
yarn drizzle-kit generate   # generate a new migration from schema changes
yarn drizzle-kit migrate    # apply pending migrations
```

In production, migrations run automatically as a Lambda invocation before each deploy (the `pgDatabase()` plugin's migrator, in `ballast.config.ts`), not via this CLI.

## Pulling production data locally

`yarn pull-production-db` dumps the production RDS database and loads it into the local `songwriters_in_seattle_development` database. Requires a local Postgres server and `PROD_DATABASE_URL` set in `.env`.

## Refreshing staging from production

`scripts/refresh-staging-from-production.ts` replaces the staging database with a copy of production's. It's a dry run unless you pass `--apply --confirm=<staging host>/<database>`, and it reads `PROD_DATABASE_URL` and `STAGING_DATABASE_URL` from the environment (set them there, not on the command line, so the passwords stay out of your shell history). By default it copies no rows from `session`, `verification`, `passkey`, `calendar_feed_tokens`, `donations` or the messaging tables, clears OAuth tokens, password hashes and Stripe customer/payment method ids, and keeps one login's password with `--keep-password-for=you@example.com`. Staging mail is redirected by `EMAIL_OVERRIDE_RECIPIENT`, but see the script's header for what else a production copy carries (e.g. payment intent ids that don't exist in staging's test-mode Stripe).
