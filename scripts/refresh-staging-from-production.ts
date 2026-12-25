#!/usr/bin/env yarn run tsx
/**
 * Replaces the staging database's contents with a copy of production's, so
 * staging has realistic data to test against.
 *
 * Staging mail can't reach real people (sst.config.ts sets
 * EMAIL_OVERRIDE_RECIPIENT for every staging Lambda), but a production copy
 * still carries things that shouldn't sit in a lower environment, so by
 * default this:
 *
 *   - copies no rows from the tables that hold secrets or private data:
 *     session, verification, passkey (bound to the production hostname
 *     anyway), calendar_feed_tokens, donations, and the messaging tables
 *     (conversations, conversation_participants, messages, message_reads,
 *     message_reports). `--keep-donations` / `--keep-messages` copy those
 *     too.
 *   - clears every account's OAuth tokens, and its password hash. Keep
 *     passwords for specific logins with `--keep-password-for=you@x.com`
 *     (repeatable), or for everyone with `--keep-passwords`.
 *   - clears the Stripe customer and payment method ids (user.stripe_
 *     customer_id, registrations/registration_requests.stripe_payment_
 *     method_id): they don't exist in staging's test-mode Stripe account.
 *     payments and donations keep their payment intent ids, so a receipt or
 *     refund for a copied payment will error on staging; and a registration
 *     copied as "awaiting_payment" may be touched by the expire-holds job.
 *
 * It dumps production, wipes staging's `public` and `drizzle` schemas
 * (rather than DROP DATABASE: staging's Lambdas hold connections), restores
 * the dump into staging in one transaction, then runs the scrubs. Staging
 * ends up at production's migration state; the next staging deploy applies
 * anything newer.
 *
 * Dry-run by default: validates the arguments and prints the plan — it
 * connects to nothing. To run it for real:
 *
 *   PROD_DATABASE_URL=...  STAGING_DATABASE_URL=...   (env, or .env)
 *   yarn tsx scripts/refresh-staging-from-production.ts \
 *     --apply --confirm=<staging host>/<staging database>
 *
 * Put the URLs in the environment, not on the command line, so the
 * passwords don't land in your shell history. Needs pg_dump and psql on the
 * PATH. Nothing here ever prints a connection string.
 *
 * Part of #349 follow-up work (staging needed refreshing before the NOT NULL
 * migration).
 */
import * as dotenv from "dotenv";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type RefreshOptions = {
  productionUrl: string | undefined;
  stagingUrl: string | undefined;
  apply: boolean;
  /** Must equal "<host>/<database>" of the target when `apply` is set. */
  confirm?: string;
  keepMessages?: boolean;
  keepDonations?: boolean;
  keepPasswords?: boolean;
  /** Emails (any case) whose password hash survives the scrub. */
  keepPasswordFor?: string[];
  /** Allow a localhost target — for testing the script itself. */
  allowLocalTarget?: boolean;
};

export type RefreshPlan = {
  source: string;
  target: string;
  excludedTableData: string[];
  wipeSql: string[];
  scrubSql: string[];
};

const ALWAYS_EXCLUDED = [
  "session",
  "verification",
  "passkey",
  "calendar_feed_tokens",
];
const MESSAGE_TABLES = [
  "conversations",
  "conversation_participants",
  "messages",
  "message_reads",
  "message_reports",
];

/** "host:port/database" — never the credentials. */
export function describeUrl(url: string): string {
  const parsed = new URL(url);
  return `${parsed.host}/${parsed.pathname.slice(1)}`;
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function planRefresh(options: RefreshOptions): RefreshPlan {
  const { productionUrl, stagingUrl } = options;
  if (!productionUrl) throw new Error("PROD_DATABASE_URL is not set");
  if (!stagingUrl) throw new Error("STAGING_DATABASE_URL is not set");

  const source = describeUrl(productionUrl);
  const target = describeUrl(stagingUrl);
  if (source === target) {
    throw new Error(
      "The staging and production URLs point at the same database — refusing.",
    );
  }
  const targetUrl = new URL(stagingUrl);
  if (/prod/i.test(targetUrl.pathname)) {
    throw new Error(
      `The target database name (${target}) looks like production — refusing.`,
    );
  }
  if (
    !options.allowLocalTarget &&
    (targetUrl.hostname === "localhost" || targetUrl.hostname === "127.0.0.1")
  ) {
    throw new Error(
      "The target is a local database; this script is for the staging server. Use `yarn pull-production-db` for a local copy.",
    );
  }
  if (options.apply && options.confirm !== target) {
    throw new Error(
      `Pass --confirm=${target} to run this against that database.`,
    );
  }

  const excluded = [
    ...ALWAYS_EXCLUDED,
    ...(options.keepDonations ? [] : ["donations"]),
    ...(options.keepMessages ? [] : MESSAGE_TABLES),
  ];

  const keepFor = (options.keepPasswordFor ?? []).map((e) =>
    e.trim().toLowerCase(),
  );
  const passwordScrub = options.keepPasswords
    ? []
    : [
        keepFor.length > 0
          ? `update account set password = null where password is not null and user_id not in (select id from "user" where lower(email) in (${keepFor.map(sqlString).join(", ")}))`
          : "update account set password = null where password is not null",
      ];

  return {
    source,
    target,
    excludedTableData: excluded,
    wipeSql: [
      "drop schema if exists public cascade",
      "drop schema if exists drizzle cascade",
      "create schema public",
    ],
    scrubSql: [
      "update account set access_token = null, refresh_token = null, id_token = null, access_token_expires_at = null, refresh_token_expires_at = null",
      ...passwordScrub,
      'update "user" set stripe_customer_id = null',
      "update registrations set stripe_payment_method_id = null",
      "update registration_requests set stripe_payment_method_id = null",
    ],
  };
}

function parseArgs(
  argv: string[],
): Omit<RefreshOptions, "productionUrl" | "stagingUrl"> {
  const value = (name: string) =>
    argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  return {
    apply: argv.includes("--apply"),
    confirm: value("confirm"),
    keepMessages: argv.includes("--keep-messages"),
    keepDonations: argv.includes("--keep-donations"),
    keepPasswords: argv.includes("--keep-passwords"),
    keepPasswordFor: argv
      .filter((a) => a.startsWith("--keep-password-for="))
      .map((a) => a.slice("--keep-password-for=".length)),
    allowLocalTarget: argv.includes("--allow-local-target"),
  };
}

// A failed child process must not surface its argv (which holds the
// connection strings) in an error message or stack trace.
function run(label: string, command: string, args: string[], stdout?: number) {
  const result = spawnSync(command, args, {
    stdio: ["ignore", stdout ?? "inherit", "inherit"],
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      `${label} failed${result.status != null ? ` (exit ${result.status})` : ""}${result.error ? `: ${result.error.message.split(" ")[0]}` : ""}`,
    );
  }
}

async function main() {
  dotenv.config();
  const options: RefreshOptions = {
    ...parseArgs(process.argv.slice(2)),
    productionUrl: process.env.PROD_DATABASE_URL,
    stagingUrl: process.env.STAGING_DATABASE_URL,
  };
  const plan = planRefresh(options);

  console.log(`Source (read only): ${plan.source}`);
  console.log(`Target (REPLACED):  ${plan.target}`);
  console.log(`Row data NOT copied from: ${plan.excludedTableData.join(", ")}`);
  console.log("After restoring, will run:");
  for (const sql of plan.scrubSql) console.log(`  ${sql}`);

  if (!options.apply) {
    console.log(
      `\nDry run only — nothing was connected to. Re-run with --apply --confirm=${plan.target}`,
    );
    return;
  }

  const productionUrl = options.productionUrl!;
  const stagingUrl = options.stagingUrl!;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sis-refresh-"));
  const dumpFile = path.join(dir, "production.sql");
  try {
    console.log("\nDumping production...");
    const fd = fs.openSync(dumpFile, "w", 0o600);
    try {
      run(
        "pg_dump",
        "pg_dump",
        [
          "--no-owner",
          "--no-privileges",
          ...plan.excludedTableData.map(
            (t) => `--exclude-table-data=public.${t}`,
          ),
          productionUrl,
        ],
        fd,
      );
    } finally {
      fs.closeSync(fd);
    }

    console.log("Wiping staging's schemas...");
    run("wipe", "psql", [
      "-v",
      "ON_ERROR_STOP=1",
      "--single-transaction",
      ...plan.wipeSql.flatMap((sql) => ["-c", sql]),
      stagingUrl,
    ]);

    console.log("Restoring into staging...");
    run("restore", "psql", [
      "-v",
      "ON_ERROR_STOP=1",
      "--single-transaction",
      "--quiet",
      "-f",
      dumpFile,
      stagingUrl,
    ]);

    console.log("Scrubbing...");
    run("scrub", "psql", [
      "-v",
      "ON_ERROR_STOP=1",
      "--single-transaction",
      ...plan.scrubSql.flatMap((sql) => ["-c", sql]),
      stagingUrl,
    ]);

    console.log("\nStaging now has:");
    run("count", "psql", [
      "-At",
      "-F",
      " ",
      "-c",
      "select 'users', count(*) from \"user\" union all select 'registrations', count(*) from registrations union all select 'registrations with no user', count(*) from registrations where user_id is null union all select 'events', count(*) from events",
      stagingUrl,
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(
    "\nDone. Staging is at production's migration state — the next staging deploy applies anything newer.",
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
