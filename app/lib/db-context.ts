import { createReadDbContext } from "@ballast-js/database/react-router";
import { db, type ReadDb } from "~/lib/db";

export type { ReadDb };

/**
 * Read-only database handle for route loaders and actions. Writes belong in
 * `*.server.ts` functions (which take a `DbOrTx`), not in route modules.
 *
 * Defaults to the shared `db` (typed down to reads), so no middleware has to
 * populate it; a test or caller can still `context.set` a different handle.
 */
export const readDbContext = createReadDbContext<ReadDb>(db);
