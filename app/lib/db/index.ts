import type {
  DbOrTx as BallastDbOrTx,
  ReadDb as BallastReadDb,
  Tx as BallastTx,
} from "@ballast-js/database";
import { createPgPool } from "@ballast-js/database/pg/pool";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as Schema from "./schema";
import { pgConnectionOptions } from "./pgSsl";
import { warmUpWithTiming } from "./coldConnectTiming";
import { highlight } from "sql-highlight";
import { DefaultLogger, LogWriter } from "drizzle-orm";
import { env } from "~/lib/env";

class HighlightedLogWriter implements LogWriter {
  write(message: string): void {
    console.log(highlight(message));
  }
}

const logger = new DefaultLogger({ writer: new HighlightedLogWriter() });

// createPgPool's defaults are sized for Lambda (see @ballast-js/database). Its
// three connections per execution environment are deliberately few: a warm
// container can live for a while, so a larger max risks exhausting the shared
// RDS instance's connection limit under concurrent invocations. Confirm
// headroom against the actual instance's max_connections before raising it.
// It keeps idle ones for five minutes, so a warm container reuses them rather
// than opening a new one for most requests (30-60 ms, seen as `pg.connect`
// spans in Sentry).
//
// pg.Pool connects lazily (only once a query actually runs), so constructing
// it unconditionally is safe wherever this module is imported, the build
// included.
//
// createPgPool sets the session's UTC option itself, so it's left out of ours.
const { options: _utc, ...connection } = pgConnectionOptions(env.DATABASE_URL);
const pool = createPgPool({
  ...connection,
  // An idle connection can die while the container is frozen between
  // requests. The pool drops the dead client and the next query opens a fresh
  // one, so logging is all that's needed.
  onError: (error) => {
    console.warn("Idle database connection failed", error);
  },
});

// A cold container's first connection takes over a second (TCP, TLS and
// password auth against RDS). Start it at module load, so it overlaps with
// the rest of the cold start instead of landing on the first request. Only in
// Lambda: the build and tests must not open connections here.
if (env.AWS_LAMBDA_FUNCTION_NAME) {
  warmUpWithTiming(pool, env.DATABASE_URL).catch((error) => {
    console.warn("Database warm-up failed", error);
  });
}

export const db = drizzle({
  client: pool,
  casing: "snake_case",
  schema: Schema,
  logger,
});

/**
 * The plain query-method surface every drizzle-orm/node-postgres database
 * handle shares, deliberately without the `$client` property `drizzle()`'s
 * return type bolts on — that property's concrete type (`Pool` here, but
 * `Client` for app/test/db.ts's single-connection test handle) differs by
 * caller,
 * and nothing that accepts a `Db`/`DbOrTx` parameter actually needs it.
 */
export type Db = NodePgDatabase<typeof Schema>;

export type Tx = BallastTx<Db>;

/** Query helpers that may run standalone or inside a caller's transaction. */
export type DbOrTx = BallastDbOrTx<Db>;

/**
 * What route loaders and actions get from `readDbContext` instead of `db`, so a
 * write has to go through a `*.server.ts` function that owns its invariants.
 */
export type ReadDb = BallastReadDb<Db>;
