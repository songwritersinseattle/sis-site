import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader, action } from "~/routes/messages/detail";
import { sessionContext, userContext } from "~/lib/auth-context";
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

import { user as userTable, messages } from "~/lib/db/schema";
import {
  startConversationWithMessage,
  getUnreadConversationCountForUser,
} from "~/lib/messages.server";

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
function makeArgs(opts: {
  userId: string;
  conversationId: number | string;
  request?: Request;
  /** The admin behind the session, when it is an impersonation (#654). */
  impersonatedBy?: string;
}): any {
  const store = new Map<unknown, unknown>([
    [userContext, { id: opts.userId }],
    [
      sessionContext,
      opts.impersonatedBy ? { impersonatedBy: opts.impersonatedBy } : null,
    ],
  ]);
  return {
    context: {
      get: (key: unknown) => store.get(key as never),
      set: (key: unknown, value: unknown) => {
        store.set(key as never, value as never);
      },
    },
    params: { conversationId: String(opts.conversationId) },
    request: opts.request ?? new Request("http://localhost/messages/1"),
  };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return new Request("http://localhost/messages/1", {
    method: "POST",
    body: formData,
  });
}

async function insertUsers(ids: string[]) {
  await db
    .insert(userTable)
    .values(ids.map((id) => ({ id, name: id, email: `${id}@example.com` })));
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("messages/detail loader", () => {
  it("returns the conversation with messages for a participant", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await loader(
      makeArgs({ userId: "u2", conversationId: started.conversationId }),
    );

    expect(result.conversation.otherParticipants).toEqual([
      { userId: "u1", name: "u1", image: null },
    ]);
    expect(result.conversation.messages).toMatchObject([{ body: "Hi" }]);
  });

  it("marks the conversation's messages read as a side effect", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    await loader(
      makeArgs({ userId: "u2", conversationId: started.conversationId }),
    );

    expect(await getUnreadConversationCountForUser("u2")).toBe(0);
  });

  it("doesn't mark it read while an admin is viewing as the member (#654)", async () => {
    await insertUsers(["u1", "u2", "admin"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await loader(
      makeArgs({
        userId: "u2",
        conversationId: started.conversationId,
        impersonatedBy: "admin",
      }),
    );

    // They still see it, but it stays unread for the member.
    expect(result.conversation).toBeTruthy();
    expect(await getUnreadConversationCountForUser("u2")).toBe(1);
  });

  it("throws 404 for a non-participant", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    await expect(
      loader(
        makeArgs({ userId: "u3", conversationId: started.conversationId }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("throws 404 for a non-numeric conversation id", async () => {
    await insertUsers(["u1"]);

    await expect(
      loader(makeArgs({ userId: "u1", conversationId: "bogus" })),
    ).rejects.toMatchObject({ status: 404 });
  });
});

// ── action: reply ─────────────────────────────────────────────────────────────

describe("messages/detail action — reply", () => {
  it("sends a reply and persists it", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await action(
      makeArgs({
        userId: "u2",
        conversationId: started.conversationId,
        request: makePostRequest({ _action: "reply", body: "Hi back" }),
      }),
    );

    expect(result).toEqual({ sent: true });
    const rows = await db.select({ body: messages.body }).from(messages);
    expect(rows.map((r) => r.body).sort()).toEqual(["Hi", "Hi back"]);
  });

  it("returns an error instead of sending an empty reply", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await action(
      makeArgs({
        userId: "u2",
        conversationId: started.conversationId,
        request: makePostRequest({ _action: "reply", body: "   " }),
      }),
    );

    expect(result).toEqual({ error: "Message can't be empty" });
  });

  it("rejects a reply from a non-participant", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await action(
      makeArgs({
        userId: "u3",
        conversationId: started.conversationId,
        request: makePostRequest({ _action: "reply", body: "Hi" }),
      }),
    );

    expect(result).toEqual({
      error: "You're not a participant in this conversation",
    });
  });

  it("throws 400 for an unknown action type", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    await expect(
      action(
        makeArgs({
          userId: "u2",
          conversationId: started.conversationId,
          request: makePostRequest({ _action: "bogus" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

// ── action: reporting (#200) ──────────────────────────────────────────────────

describe("messages/detail action — reporting", () => {
  it("reports a message and reflects it in the loader's viewerReports", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await action(
      makeArgs({
        userId: "u2",
        conversationId: started.conversationId,
        request: makePostRequest({
          _action: "reportMessage",
          messageId: String(started.messageId),
        }),
      }),
    );

    expect(result).toEqual({ ok: true, isNew: true });
    const loaded = await loader(
      makeArgs({ userId: "u2", conversationId: started.conversationId }),
    );
    expect(loaded.viewerReports).toEqual({
      conversationReported: false,
      reportedMessageIds: [started.messageId],
    });
  });

  it("reports the whole conversation", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await action(
      makeArgs({
        userId: "u2",
        conversationId: started.conversationId,
        request: makePostRequest({ _action: "reportConversation" }),
      }),
    );

    expect(result).toEqual({ ok: true, isNew: true });
  });

  it("refuses a report from a non-participant", async () => {
    await insertUsers(["u1", "u2", "u3"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = await action(
      makeArgs({
        userId: "u3",
        conversationId: started.conversationId,
        request: makePostRequest({ _action: "reportConversation" }),
      }),
    );

    expect(result).toEqual({ error: "Conversation not found" });
  });
});
