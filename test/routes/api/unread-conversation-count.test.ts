import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader } from "~/routes/api/unread-conversation-count";
import { userContext } from "~/lib/auth-context";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import { user as userTable } from "~/lib/db/schema";
import { startConversationWithMessage } from "~/lib/messages.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function makeArgs(userId: string | null) {
  const context = new Map();
  context.set(userContext, userId ? { id: userId } : null);
  return {
    request: new Request("http://localhost/api/unread-conversation-count"),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

async function insertUsers(ids: string[]) {
  await db
    .insert(userTable)
    .values(ids.map((id) => ({ id, name: id, email: `${id}@example.com` })));
}

describe("api/unread-conversation-count loader", () => {
  it("returns 0 for an anonymous visitor", async () => {
    const response = await loader(makeArgs(null));
    expect(await response.json()).toEqual({ count: 0 });
  });

  it("returns 0 for a signed-in user with no unread conversations", async () => {
    await insertUsers(["u1"]);

    const response = await loader(makeArgs("u1"));
    expect(await response.json()).toEqual({ count: 0 });
  });

  it("counts conversations with an unread message for a signed-in user", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const response = await loader(makeArgs("u2"));
    expect(await response.json()).toEqual({ count: 1 });
  });
});
