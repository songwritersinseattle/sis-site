import type { Backfills } from "@ballast-js/database/pg/migrator";

/**
 * Data backfills the migrator runs after a deploy's SQL migrations (see
 * pgDatabase() in ballast.config.ts): data that has to move along with a schema change
 * and can't be done in plain SQL, such as giving files from before a feature
 * an attachment (the image backfills, #496 and #497, which were removed with
 * the columns they read, #505).
 *
 * To add one, write a function that returns a `BackfillReport` and list it in
 * `backfills` below. It runs on every deploy, so it has to be idempotent: a
 * run with nothing left to do should cost a query or two. A problem with one
 * record belongs in `problems` (reported to Sentry, not fatal); throwing is
 * for the whole backfill failing, and is reported too. Neither blocks the
 * deploy. Delete it, along with whatever it reads, once every environment has
 * been through it.
 */
/** Run in order, after the SQL migrations, before the web function goes live. */
const backfills: Backfills = [];

export default backfills;
