import {
  vi,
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

vi.mock("~/lib/events/emails.server", () => ({
  sendReportedNotification: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

import { user, userRoles, messages, reports } from "~/lib/db/schema";
import {
  startConversationWithMessage,
  sendMessageToConversation,
} from "~/lib/messages.server";
import {
  getReportedMessages,
  getViewerReportsForConversation,
  deleteReportedMessage,
} from "~/lib/messageModeration.server";
import {
  notifyReported,
  reportTarget,
  resolveReports,
} from "~/lib/reports.server";
import { sendReportedNotification } from "~/lib/events/emails.server";
import { defineAbilitiesFor } from "~/lib/abilities";

// What the route hands in: a signed-in member with no special roles.
const memberAbility = (id: string) => defineAbilitiesFor({ id, roles: [] });

const reportMessage = ({
  messageId,
  reporterId,
  reason,
}: {
  messageId: number;
  reporterId: string;
  reason?: string;
}) => reportTarget({ kind: "message", messageId }, reporterId, reason);

const reportConversation = ({
  conversationId,
  reporterId,
}: {
  conversationId: number;
  reporterId: string;
}) => reportTarget({ kind: "conversation", conversationId }, reporterId);

const dismissMessageReports = (messageId: number) =>
  resolveReports({ kind: "message", messageId });

const dismissConversationReports = (conversationId: number) =>
  resolveReports({ kind: "conversation", conversationId });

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

async function startThread(body = "Hi") {
  await insertUsers(["u1", "u2", "u3"]);
  const started = await startConversationWithMessage("u1", "u2", body);
  if ("error" in started) throw new Error(started.error);
  return started;
}

describe("reportMessage", () => {
  it("records a report against the other participant's message", async () => {
    const { messageId } = await startThread();

    const result = await reportMessage({
      messageId,
      reporterId: "u2",
      reason: "  Harassment  ",
    });

    expect(result).toEqual({ ok: true, isNew: true });
    const [report] = await db.select().from(reports);
    expect(report).toMatchObject({
      kind: "message",
      messageId,
      // A message report doesn't store its conversation.
      conversationId: null,
      reporterId: "u2",
      reason: "Harassment",
      resolved: false,
    });
  });

  it("is idempotent per (message, reporter)", async () => {
    const { messageId } = await startThread();
    await reportMessage({ messageId, reporterId: "u2" });

    const second = await reportMessage({ messageId, reporterId: "u2" });

    expect(second).toEqual({ ok: true, isNew: false });
    expect(await db.select().from(reports)).toHaveLength(1);
  });

  it("rejects reporting your own message", async () => {
    const { messageId } = await startThread();

    const result = await reportMessage({ messageId, reporterId: "u1" });

    expect(result).toEqual({ error: "You can't report your own message" });
  });

  it("treats a non-participant as not found", async () => {
    const { messageId } = await startThread();

    const result = await reportMessage({ messageId, reporterId: "u3" });

    expect(result).toEqual({ error: "Message not found" });
    expect(await db.select().from(reports)).toHaveLength(0);
  });

  it("returns not found for a missing message", async () => {
    await insertUsers(["u1"]);

    expect(await reportMessage({ messageId: 9999, reporterId: "u1" })).toEqual({
      error: "Message not found",
    });
  });
});

describe("reportConversation", () => {
  it("records a conversation-level report and dedupes repeats", async () => {
    const { conversationId } = await startThread();

    const first = await reportConversation({
      conversationId,
      reporterId: "u2",
    });
    const second = await reportConversation({
      conversationId,
      reporterId: "u2",
    });

    expect(first).toEqual({ ok: true, isNew: true });
    expect(second).toEqual({ ok: true, isNew: false });
    const rows = await db.select().from(reports);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "conversation",
      conversationId,
      messageId: null,
    });
  });

  it("lets the same member report both a message and the conversation", async () => {
    const { conversationId, messageId } = await startThread();

    await reportMessage({ messageId, reporterId: "u2" });
    const result = await reportConversation({
      conversationId,
      reporterId: "u2",
    });

    expect(result).toEqual({ ok: true, isNew: true });
    expect(await db.select().from(reports)).toHaveLength(2);
  });

  it("treats a non-participant as not found", async () => {
    const { conversationId } = await startThread();

    expect(
      await reportConversation({ conversationId, reporterId: "u3" }),
    ).toEqual({ error: "Conversation not found" });
  });
});

describe("getViewerReportsForConversation", () => {
  it("returns only the viewer's own reports", async () => {
    const { conversationId, messageId } = await startThread();
    await sendMessageToConversation(
      conversationId,
      "u2",
      memberAbility("u2"),
      "Reply",
    );
    await reportMessage({ messageId, reporterId: "u2" });
    await reportConversation({ conversationId, reporterId: "u2" });

    expect(await getViewerReportsForConversation(conversationId, "u2")).toEqual(
      { conversationReported: true, reportedMessageIds: [messageId] },
    );
    expect(await getViewerReportsForConversation(conversationId, "u1")).toEqual(
      { conversationReported: false, reportedMessageIds: [] },
    );
  });
});

describe("getReportedMessages", () => {
  it("returns an empty queue when nothing is reported", async () => {
    expect(await getReportedMessages()).toEqual([]);
  });

  it("limits a message report to a few preceding messages of context", async () => {
    const { conversationId } = await startThread("m1");
    for (const body of ["m2", "m3", "m4", "m5"]) {
      await sendMessageToConversation(
        conversationId,
        "u1",
        memberAbility("u1"),
        body,
      );
    }
    const all = await db.select().from(messages).orderBy(messages.id);
    const target = all[4]; // m5, with m1 outside the 3-message context window
    await reportMessage({
      messageId: target.id,
      reporterId: "u2",
      reason: "spam",
    });

    const [item] = await getReportedMessages();

    expect(item.kind).toBe("message");
    expect(item.reportCount).toBe(1);
    expect(item.reasons).toEqual(["spam"]);
    expect(item.reporterNames).toEqual(["u2"]);
    expect(item.participants.map((p) => p.userId).sort()).toEqual(["u1", "u2"]);
    expect(item.messages.map((m) => m.body)).toEqual(["m2", "m3", "m4", "m5"]);
    expect(item.messages.filter((m) => m.isReported)).toHaveLength(1);
  });

  it("shows a reported conversation in full", async () => {
    const { conversationId } = await startThread("m1");
    await sendMessageToConversation(
      conversationId,
      "u2",
      memberAbility("u2"),
      "m2",
    );
    await reportConversation({ conversationId, reporterId: "u2" });

    const [item] = await getReportedMessages();

    expect(item.kind).toBe("conversation");
    expect(item.messageId).toBeNull();
    expect(item.messages.map((m) => m.body)).toEqual(["m1", "m2"]);
  });

  it("omits resolved reports", async () => {
    const { conversationId, messageId } = await startThread();
    await reportMessage({ messageId, reporterId: "u2" });
    await reportConversation({ conversationId, reporterId: "u2" });

    await dismissMessageReports(messageId);
    expect((await getReportedMessages()).map((i) => i.kind)).toEqual([
      "conversation",
    ]);

    await dismissConversationReports(conversationId);
    expect(await getReportedMessages()).toEqual([]);
  });
});

describe("deleteReportedMessage", () => {
  it("removes the message and its reports from the queue", async () => {
    const { messageId } = await startThread();
    await reportMessage({ messageId, reporterId: "u2" });

    await deleteReportedMessage(messageId);

    expect(
      await db.select().from(messages).where(eq(messages.id, messageId)),
    ).toEqual([]);
    expect(await getReportedMessages()).toEqual([]);
  });
});

describe("notifyReported for messages", () => {
  it("emails opted-in superadmins without quoting the message", async () => {
    const { messageId } = await startThread("secret words");
    await insertUsers(["admin"]);
    await db.insert(userRoles).values({ userId: "admin", role: "superadmin" });
    vi.mocked(sendReportedNotification).mockClear();

    await notifyReported({ kind: "message", messageId }, "u2", "rude");

    expect(sendReportedNotification).toHaveBeenCalledTimes(1);
    expect(sendReportedNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: "admin@example.com" }),
      expect.objectContaining({ email: "u2@example.com" }),
      {
        subject: "Message reported",
        description: "a message",
        url: "/admin/users/message-reports",
        ctaLabel: "Review in moderation queue",
      },
      "rude",
    );
  });
});
