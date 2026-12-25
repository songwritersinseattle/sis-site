import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { readDbContext } from "~/lib/db-context";
import {
  user as userTable,
  account as accountTable,
  passkey as passkeyTable,
} from "~/lib/db/authSchema";
import { db, setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";
import { loader } from "~/routes/api/login-provider-hint";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(email: string | null): any {
  const url = email
    ? `http://localhost/api/login-provider-hint?email=${encodeURIComponent(email)}`
    : "http://localhost/api/login-provider-hint";
  return { request: new Request(url), context: new Map([[readDbContext, db]]) };
}

describe("api/login-provider-hint loader", () => {
  it("returns { provider: null } when no email is given", async () => {
    const response = await loader(makeArgs(null));
    expect(await response.json()).toEqual({ provider: null });
  });

  it("returns { provider: null } when no user matches the email", async () => {
    const response = await loader(makeArgs("nobody@example.com"));
    expect(await response.json()).toEqual({ provider: null });
  });

  it("returns { provider: null } when the account has a password set", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });
    await db.insert(accountTable).values([
      {
        id: "a1",
        accountId: "u1",
        providerId: "credential",
        issuer: "local:credential",
        userId: "u1",
        password: "hashed",
      },
      {
        id: "a2",
        accountId: "g1",
        providerId: "google",
        issuer: "local:oauth:google",
        userId: "u1",
      },
    ]);

    const response = await loader(makeArgs("alice@example.com"));
    expect(await response.json()).toEqual({ provider: null });
  });

  it("returns the social provider when the account has no password", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });
    await db.insert(accountTable).values({
      id: "a1",
      accountId: "g1",
      providerId: "google",
      issuer: "local:oauth:google",
      userId: "u1",
    });

    const response = await loader(makeArgs("alice@example.com"));
    expect(await response.json()).toEqual({ provider: "google" });
  });

  it('returns "unclaimed" for an account with no sign-in method at all', async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Guest", email: "guest@example.com" });

    const response = await loader(makeArgs("guest@example.com"));
    expect(await response.json()).toEqual({ provider: "unclaimed" });
  });

  it("returns { provider: null } for a passkey-only account", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });
    await db.insert(passkeyTable).values({
      id: "pk1",
      publicKey: "key",
      userId: "u1",
      credentialID: "cred1",
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false,
    });

    const response = await loader(makeArgs("alice@example.com"));
    expect(await response.json()).toEqual({ provider: null });
  });
});
