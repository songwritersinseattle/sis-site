import { readFileSync } from "node:fs";
import path from "node:path";
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { sql } from "drizzle-orm";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { account, user } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const [dedupeStatement] = readFileSync(
  path.resolve(process.cwd(), "drizzle/0035_unique_account_identity.sql"),
  "utf-8",
).split("--> statement-breakpoint");

async function insertUser(id: string) {
  await db
    .insert(user)
    .values({ id, name: id, email: `${id}@example.com`, emailVerified: true });
}

function googleAccount(id: string, userId: string, createdAt: string) {
  return {
    id,
    userId,
    providerId: "google",
    accountId: "google-subject",
    createdAt: new Date(createdAt),
  };
}

describe("account identity", () => {
  it("rejects a second row for the same provider account", async () => {
    await insertUser("one");
    await db.insert(account).values(googleAccount("a", "one", "2026-01-01"));

    await expect(
      db.insert(account).values(googleAccount("b", "one", "2026-02-01")),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        constraint: "account_provider_id_account_id_unique",
      }),
    });
  });

  it("keeps only the newest of a member's duplicate rows when migrating", async () => {
    await db.execute(
      sql`alter table account drop constraint account_provider_id_account_id_unique`,
    );
    await insertUser("one");
    await db
      .insert(account)
      .values([
        { ...googleAccount("old", "one", "2026-01-01") },
        { ...googleAccount("new", "one", "2026-09-01") },
      ]);

    await db.execute(sql.raw(dedupeStatement));

    const rows = await db.select({ id: account.id }).from(account);
    expect(rows).toEqual([{ id: "new" }]);
  });

  it("leaves a duplicate spanning two members for a person to sort out", async () => {
    await db.execute(
      sql`alter table account drop constraint account_provider_id_account_id_unique`,
    );
    await insertUser("one");
    await insertUser("two");
    await db
      .insert(account)
      .values([
        googleAccount("first", "one", "2026-01-01"),
        googleAccount("second", "two", "2026-09-01"),
      ]);

    await db.execute(sql.raw(dedupeStatement));

    expect(await db.select().from(account)).toHaveLength(2);
  });
});
