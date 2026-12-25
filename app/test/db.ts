import fs from "fs";
import path from "path";
import { parse as parseDotenv } from "dotenv";
import { createPgTestDatabase } from "@ballast-js/database/pg/testing";
import * as Schema from "~/lib/db/schema";

// TEST_DATABASE_URL is read straight from process.env, bypassing ~/lib/env
// (which vitest.config.ts aliases to a dummy test double so a developer's .env
// never leaks into the rest of the suite — see efe84bd). CI sets
// TEST_DATABASE_URL as a real env var, but locally nothing loads .env anymore
// now that alias is in place, so pull in just this one var here rather than
// reintroducing a blanket dotenv/config that would undo that isolation for
// every other var.
if (!process.env.TEST_DATABASE_URL) {
  const envPath = path.resolve(import.meta.dirname, "../../.env");
  if (fs.existsSync(envPath)) {
    const parsed = parseDotenv(fs.readFileSync(envPath));
    if (parsed.TEST_DATABASE_URL) {
      process.env.TEST_DATABASE_URL = parsed.TEST_DATABASE_URL;
    }
  }
}

// See agent-docs/testing.md for how the worker databases and transactions work.
export const {
  db,
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
} = createPgTestDatabase({ schema: Schema });

/**
 * Gives a user a credential `account` row so it counts as a claimed account
 * (the user repository's claimedUserCondition) — a bare `user` insert is an
 * unclaimed placeholder, hidden from the member directory, profile pages
 * and messaging. For tests whose users are meant to be ordinary members.
 */
export async function insertCredentialAccount(userId: string) {
  await db.insert(Schema.account).values({
    id: `credential-${userId}`,
    accountId: userId,
    providerId: "credential",
    issuer: "local:credential",
    userId,
  });
}

let testUserCounter = 0;

/**
 * Inserts a user with a unique id/email and returns its id — for fixtures
 * that need a registration's (required) user but don't care who it is
 * (registrations.userId is NOT NULL, #349). Not given an `account` row, so
 * it's an unclaimed placeholder as far as claimedUserCondition goes.
 */
export async function insertTestUser(): Promise<string> {
  testUserCounter += 1;
  const id = `test-user-${testUserCounter}`;
  await db.insert(Schema.user).values({
    id,
    name: `Test User ${testUserCounter}`,
    email: `${id}@example.com`,
  });
  return id;
}
