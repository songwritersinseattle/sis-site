import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eq } from "drizzle-orm";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";
import { session, user, userRestrictions } from "~/lib/db/schema";
import {
  isUserRestricted,
  liftUserRestriction,
  restrictUser,
} from "~/lib/userRestrictions.server";
import {
  sendMessageToConversation,
  startConversationWithMessage,
} from "~/lib/messages.server";
import { getReportedMessages } from "~/lib/messageModeration.server";
import { reportTarget } from "~/lib/reports.server";
import { deactivateUsers } from "~/lib/users.server";
import { defineAbilitiesFor } from "~/lib/abilities";

// What the route hands in: a signed-in member with no special roles.
const memberAbility = (id: string) => defineAbilitiesFor({ id, roles: [] });

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUsers(ids: string[]) {
  await db
    .insert(user)
    .values(ids.map((id) => ({ id, name: id, email: `${id}@example.com` })));
}

describe("user restrictions", () => {
  it("restricts and lifts a restriction", async () => {
    await insertUsers(["u1"]);
    expect(await isUserRestricted("u1", "messaging")).toBe(false);

    await restrictUser("u1", "messaging", "  spam  ");
    expect(await isUserRestricted("u1", "messaging")).toBe(true);
    const [row] = await db.select().from(userRestrictions);
    expect(row.reason).toBe("spam");

    await liftUserRestriction("u1", "messaging");
    expect(await isUserRestricted("u1", "messaging")).toBe(false);
  });

  it("throws on a duplicate restriction instead of overwriting", async () => {
    await insertUsers(["u1"]);
    await restrictUser("u1", "messaging", "first");

    await expect(restrictUser("u1", "messaging", "second")).rejects.toThrow(
      /user_restrictions/,
    );
  });
});

describe("messaging suspension enforcement", () => {
  it("blocks starting a conversation and replying, but not receiving", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);
    await restrictUser("u1", "messaging", null);

    const start = await startConversationWithMessage("u1", "u2", "Again");
    const reply = await sendMessageToConversation(
      started.conversationId,
      "u1",
      memberAbility("u1"),
      "Reply",
    );
    const fromOther = await sendMessageToConversation(
      started.conversationId,
      "u2",
      memberAbility("u2"),
      "Still here",
    );

    expect(start).toEqual({
      error: "Your ability to send messages has been suspended.",
    });
    expect(reply).toEqual({
      error: "Your ability to send messages has been suspended.",
    });
    expect("messageId" in fromOther).toBe(true);
  });

  it("flags suspended participants in the reports queue", async () => {
    await insertUsers(["u1", "u2"]);
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);
    await reportTarget({ kind: "message", messageId: started.messageId }, "u2");
    await restrictUser("u1", "messaging", null);

    const [item] = await getReportedMessages();

    const byId = Object.fromEntries(
      item.participants.map((p) => [p.userId, p.messagingSuspended]),
    );
    expect(byId).toEqual({ u1: true, u2: false });
  });
});

describe("deactivateUsers", () => {
  it("bans the accounts and ends their sessions", async () => {
    await insertUsers(["u1", "u2"]);
    await db.insert(session).values({
      id: "s1",
      token: "t1",
      userId: "u1",
      expiresAt: new Date(Date.now() + 100000),
    });

    await deactivateUsers(["u1"], "abuse");

    const [u1] = await db.select().from(user).where(eq(user.id, "u1"));
    const [u2] = await db.select().from(user).where(eq(user.id, "u2"));
    expect(u1).toMatchObject({ banned: true, banReason: "abuse" });
    expect(u2.banned).not.toBe(true);
    expect(await db.select().from(session)).toHaveLength(0);
  });
});
