import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader } from "~/routes/messages/index";
import { userContext } from "~/lib/auth-context";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

// ── imports that need mocks to be registered first ────────────────────────────

import { user as userTable } from "~/lib/db/schema";
import { startConversationWithMessage } from "~/lib/messages.server";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(userId: string): any {
  const store = new Map([[userContext, { id: userId }]]);
  return { context: { get: (key: unknown) => store.get(key as never) } };
}

async function insertUsers(ids: string[]) {
  await db
    .insert(userTable)
    .values(ids.map((id) => ({ id, name: id, email: `${id}@example.com` })));
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("messages/index loader", () => {
  it("returns the signed-in user's conversations", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await loader(makeArgs("u2"));

    expect(result.conversations).toHaveLength(1);
    expect(result.conversations[0].conversationId).toBe(started.conversationId);
  });

  it("returns an empty list for a user with no conversations", async () => {
    await insertUsers(["u1"]);

    const result = await loader(makeArgs("u1"));
    expect(result.conversations).toEqual([]);
  });
});
