import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { eq } from "drizzle-orm";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  conversationParticipants,
  conversations,
  messageReads,
  messages,
  notificationOverrides,
  session,
  user,
} from "~/lib/db/schema";
import { sendNewMessageNotificationJob } from "~/jobs/sendNewMessageNotification";
import { mockSendMail } from "~/test/mailTransport";
import type { JobProducer } from "@ballast-js/jobs";
import { withJobProducer } from "@ballast-js/jobs/testing";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function fakeMailTransport() {
  return {
    sendMail: mockSendMail(),
  };
}

async function insertConversationAndMessage({
  messageCreatedAt = new Date("2024-01-01T12:00:00Z"),
  optedIn = true,
}: {
  messageCreatedAt?: Date;
  optedIn?: boolean;
} = {}) {
  await db.insert(user).values([
    { id: "sender", name: "Sam Sender", email: "sam@example.com" },
    { id: "recipient", name: "Ruby Recipient", email: "ruby@example.com" },
  ]);
  if (!optedIn) {
    await db.insert(notificationOverrides).values({
      userId: "recipient",
      notificationType: "newMessage",
      enabled: false,
    });
  }

  const [conversation] = await db
    .insert(conversations)
    .values({})
    .returning({ id: conversations.id });
  const participants = await db
    .insert(conversationParticipants)
    .values([
      { conversationId: conversation.id, userId: "sender" },
      { conversationId: conversation.id, userId: "recipient" },
    ])
    .returning({
      id: conversationParticipants.id,
      userId: conversationParticipants.userId,
    });
  const senderParticipantId = participants.find(
    (p) => p.userId === "sender",
  )!.id;
  const recipientParticipantId = participants.find(
    (p) => p.userId === "recipient",
  )!.id;

  const [message] = await db
    .insert(messages)
    .values({
      senderParticipantId,
      body: "Hey, want to co-write sometime?",
      createdAt: messageCreatedAt,
    })
    .returning({ id: messages.id });

  return {
    conversationId: conversation.id,
    messageId: message.id,
    recipientParticipantId,
  };
}

describe("sendNewMessageNotificationJob.handler", () => {
  it("emails the recipient about the message", async () => {
    const { conversationId, messageId } = await insertConversationAndMessage();
    const mailTransport = fakeMailTransport();

    await sendNewMessageNotificationJob.handler(
      { conversationId, messageId, recipientUserId: "recipient" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).toHaveBeenCalledTimes(1);
    const [mail] = mailTransport.sendMail.mock.calls[0];
    expect(mail.to).toBe("ruby@example.com");
    expect(mail.subject).toContain("Sam Sender");
    expect(mail.text).toContain("co-write");
  });

  it("no-ops when the recipient has opted out", async () => {
    const { conversationId, messageId } = await insertConversationAndMessage({
      optedIn: false,
    });
    const mailTransport = fakeMailTransport();

    await sendNewMessageNotificationJob.handler(
      { conversationId, messageId, recipientUserId: "recipient" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  it("no-ops when the recipient already read the message in-app", async () => {
    const { conversationId, messageId, recipientParticipantId } =
      await insertConversationAndMessage();
    await db
      .insert(messageReads)
      .values({ messageId, participantId: recipientParticipantId });
    const mailTransport = fakeMailTransport();

    await sendNewMessageNotificationJob.handler(
      { conversationId, messageId, recipientUserId: "recipient" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  it("no-ops when the recipient has been active on the site since the message was sent", async () => {
    const messageCreatedAt = new Date("2024-01-01T12:00:00Z");
    const { conversationId, messageId } = await insertConversationAndMessage({
      messageCreatedAt,
    });
    await db.insert(session).values({
      id: "s1",
      token: "token1",
      userId: "recipient",
      expiresAt: new Date("2024-02-01T00:00:00Z"),
      updatedAt: new Date("2024-01-01T13:00:00Z"),
    });
    const mailTransport = fakeMailTransport();

    await sendNewMessageNotificationJob.handler(
      { conversationId, messageId, recipientUserId: "recipient" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  it("still emails when the recipient's most recent session activity predates the message", async () => {
    const messageCreatedAt = new Date("2024-01-01T12:00:00Z");
    const { conversationId, messageId } = await insertConversationAndMessage({
      messageCreatedAt,
    });
    await db.insert(session).values({
      id: "s1",
      token: "token1",
      userId: "recipient",
      expiresAt: new Date("2024-02-01T00:00:00Z"),
      updatedAt: new Date("2024-01-01T11:00:00Z"),
    });
    const mailTransport = fakeMailTransport();

    await sendNewMessageNotificationJob.handler(
      { conversationId, messageId, recipientUserId: "recipient" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).toHaveBeenCalledTimes(1);
  });

  it("no-ops when the message no longer exists", async () => {
    await db
      .insert(user)
      .values({ id: "recipient", name: "Ruby", email: "ruby@example.com" });
    const mailTransport = fakeMailTransport();

    await sendNewMessageNotificationJob.handler(
      { conversationId: 1, messageId: 999999, recipientUserId: "recipient" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });

  it("no-ops when the recipient no longer exists", async () => {
    const { conversationId, messageId } = await insertConversationAndMessage();
    await db.delete(user).where(eq(user.id, "recipient"));
    const mailTransport = fakeMailTransport();

    await sendNewMessageNotificationJob.handler(
      { conversationId, messageId, recipientUserId: "recipient" },
      { db, mailTransport, listmonk: null },
    );

    expect(mailTransport.sendMail).not.toHaveBeenCalled();
  });
});

describe("sendNewMessageNotificationJob.perform", () => {
  it("queues the job with its 5-minute delay", async () => {
    const perform = vi.fn<JobProducer["perform"]>(async () => {});
    const payload = {
      conversationId: 1,
      messageId: 2,
      recipientUserId: "recipient",
    };

    await withJobProducer({ perform }, () =>
      sendNewMessageNotificationJob.perform(payload),
    );

    expect(perform).toHaveBeenCalledWith(
      expect.objectContaining({
        jobName: "sendNewMessageNotification",
        payload,
        delaySeconds: 300,
      }),
    );
  });
});
