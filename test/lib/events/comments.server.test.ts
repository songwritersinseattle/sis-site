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
  db,
  insertCredentialAccount,
} from "~/test/db";
import {
  getEventComments,
  countVisibleEventComments,
  createEventComment,
  getCommentThreadParticipants,
} from "~/lib/events/comments.server";
import {
  eventCategories,
  reports,
  eventComments,
  events,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUser(id = "u1") {
  await db
    .insert(user)
    .values({ id, name: `User ${id}`, email: `${id}@example.com` });
  return id;
}

let eventCounter = 0;

async function insertEvent() {
  eventCounter += 1;
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${eventCounter}` })
    .returning({ id: eventCategories.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning();
  return event.id;
}

describe("createEventComment", () => {
  it("inserts a top-level comment", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();

    const result = await createEventComment({
      eventId,
      userId,
      body: "Great show!",
      parentCommentId: null,
    });

    expect("comment" in result).toBe(true);
    if (!("comment" in result)) throw new Error("expected a comment");
    expect(result.comment.eventId).toBe(eventId);
    expect(result.comment.userId).toBe(userId);
    expect(result.comment.body).toBe("Great show!");
    expect(result.comment.parentCommentId).toBeNull();
    expect(result.comment.moderationStatus).toBe("visible");
  });

  it("trims whitespace from the body", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();

    const result = await createEventComment({
      eventId,
      userId,
      body: "  padded  ",
      parentCommentId: null,
    });

    if (!("comment" in result)) throw new Error("expected a comment");
    expect(result.comment.body).toBe("padded");
  });

  it("rejects an empty or whitespace-only body", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();

    const result = await createEventComment({
      eventId,
      userId,
      body: "   ",
      parentCommentId: null,
    });

    expect(result).toEqual({ error: "Comment can't be empty" });
  });

  it("inserts a reply with a valid parentCommentId", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    const [parent] = await db
      .insert(eventComments)
      .values({ eventId, userId, body: "Top level" })
      .returning();

    const result = await createEventComment({
      eventId,
      userId,
      body: "A reply",
      parentCommentId: parent.id,
    });

    if (!("comment" in result)) throw new Error("expected a comment");
    expect(result.comment.parentCommentId).toBe(parent.id);
  });

  it("rejects a parentCommentId that doesn't exist", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();

    const result = await createEventComment({
      eventId,
      userId,
      body: "A reply",
      parentCommentId: 999999,
    });

    expect(result).toEqual({ error: "Comment not found" });
  });

  it("rejects a parentCommentId belonging to a different event", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    const otherEventId = await insertEvent();
    const [parent] = await db
      .insert(eventComments)
      .values({ eventId: otherEventId, userId, body: "Top level" })
      .returning();

    const result = await createEventComment({
      eventId,
      userId,
      body: "A reply",
      parentCommentId: parent.id,
    });

    expect(result).toEqual({ error: "Comment not found" });
  });

  it("rejects posting when comments are disabled on the event", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    await db
      .update(events)
      .set({ commentsEnabled: false })
      .where(eq(events.id, eventId));

    const result = await createEventComment({
      eventId,
      userId,
      body: "Shouldn't post",
      parentCommentId: null,
    });

    expect(result).toEqual({ error: "Comments are disabled for this event" });
  });

  it("rejects a reply when comments are disabled on the event", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    const [parent] = await db
      .insert(eventComments)
      .values({ eventId, userId, body: "Top level" })
      .returning();
    await db
      .update(events)
      .set({ commentsEnabled: false })
      .where(eq(events.id, eventId));

    const result = await createEventComment({
      eventId,
      userId,
      body: "A reply",
      parentCommentId: parent.id,
    });

    expect(result).toEqual({ error: "Comments are disabled for this event" });
  });
});

describe("getEventComments", () => {
  it("returns comments in chronological order with author info", async () => {
    const userId = await insertUser("u1");
    const eventId = await insertEvent();
    const [first] = await db
      .insert(eventComments)
      .values({ eventId, userId, body: "First" })
      .returning();
    const [second] = await db
      .insert(eventComments)
      .values({ eventId, userId, body: "Second" })
      .returning();

    const comments = await getEventComments(eventId);

    expect(comments.map((c) => c.id)).toEqual([first.id, second.id]);
    expect(comments[0]).toMatchObject({
      body: "First",
      authorId: userId,
      authorName: "User u1",
    });
  });

  it("keeps a hidden comment's position but blanks its body and author", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    await db.insert(eventComments).values({
      eventId,
      userId,
      body: "Visible",
      moderationStatus: "visible",
    });
    await db.insert(eventComments).values({
      eventId,
      userId,
      body: "Buy cheap watches now",
      moderationStatus: "hidden",
    });

    const comments = await getEventComments(eventId);

    expect(comments).toEqual([
      expect.objectContaining({ body: "Visible", hidden: false }),
      expect.objectContaining({
        body: "",
        authorName: "",
        authorImage: null,
        hidden: true,
      }),
    ]);
  });

  it("flags only the comments the viewer themselves has reported", async () => {
    const author = await insertUser("author");
    const viewer = await insertUser("viewer");
    const other = await insertUser("other");
    const eventId = await insertEvent();
    const [reportedByViewer, reportedByOther, unreported] = await db
      .insert(eventComments)
      .values([
        { eventId, userId: author, body: "Reported by the viewer" },
        { eventId, userId: author, body: "Reported by someone else" },
        { eventId, userId: author, body: "Never reported" },
      ])
      .returning();
    await db.insert(reports).values([
      {
        kind: "event_comment",
        eventCommentId: reportedByViewer.id,
        reporterId: viewer,
      },
      {
        kind: "event_comment",
        eventCommentId: reportedByOther.id,
        reporterId: other,
      },
    ]);

    const comments = await getEventComments(eventId, viewer);

    expect(
      Object.fromEntries(comments.map((c) => [c.id, c.reportedByViewer])),
    ).toEqual({
      [reportedByViewer.id]: true,
      [reportedByOther.id]: false,
      [unreported.id]: false,
    });
  });

  it("never flags a comment as reported for a logged-out viewer", async () => {
    const author = await insertUser("author");
    const reporter = await insertUser("reporter");
    const eventId = await insertEvent();
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId, userId: author, body: "Reported" })
      .returning();
    await db.insert(reports).values({
      kind: "event_comment",
      eventCommentId: comment.id,
      reporterId: reporter,
    });

    const comments = await getEventComments(eventId);

    expect(comments.map((c) => c.reportedByViewer)).toEqual([false]);
  });

  it("keeps a reply nested under a hidden parent instead of orphaning it", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    const [hiddenParent] = await db
      .insert(eventComments)
      .values({
        eventId,
        userId,
        body: "Spam",
        moderationStatus: "hidden",
      })
      .returning();
    await db.insert(eventComments).values({
      eventId,
      userId,
      body: "A reply",
      parentCommentId: hiddenParent.id,
    });

    const comments = await getEventComments(eventId);

    expect(comments).toEqual([
      expect.objectContaining({
        id: hiddenParent.id,
        hidden: true,
        parentCommentId: null,
      }),
      expect.objectContaining({
        body: "A reply",
        parentCommentId: hiddenParent.id,
      }),
    ]);
  });

  it("only returns comments for the requested event", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    const otherEventId = await insertEvent();
    await db.insert(eventComments).values({ eventId, userId, body: "Mine" });
    await db
      .insert(eventComments)
      .values({ eventId: otherEventId, userId, body: "Not mine" });

    const comments = await getEventComments(eventId);

    expect(comments.map((c) => c.body)).toEqual(["Mine"]);
  });

  it("includes parentCommentId for replies", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    const [parent] = await db
      .insert(eventComments)
      .values({ eventId, userId, body: "Top level" })
      .returning();
    await db
      .insert(eventComments)
      .values({ eventId, userId, body: "A reply", parentCommentId: parent.id });

    const comments = await getEventComments(eventId);

    expect(comments).toEqual([
      expect.objectContaining({ body: "Top level", parentCommentId: null }),
      expect.objectContaining({ body: "A reply", parentCommentId: parent.id }),
    ]);
  });
});

describe("countVisibleEventComments", () => {
  it("counts replies but not hidden comments, and only for the requested event", async () => {
    const userId = await insertUser();
    const eventId = await insertEvent();
    const otherEventId = await insertEvent();
    const [parent] = await db
      .insert(eventComments)
      .values({ eventId, userId, body: "Top" })
      .returning({ id: eventComments.id });
    await db.insert(eventComments).values({
      eventId,
      userId,
      body: "Reply",
      parentCommentId: parent.id,
    });
    await db.insert(eventComments).values({
      eventId,
      userId,
      body: "Spam",
      moderationStatus: "hidden",
    });
    await db
      .insert(eventComments)
      .values({ eventId: otherEventId, userId, body: "Elsewhere" });

    expect(await countVisibleEventComments(eventId)).toBe(2);
  });

  it("returns 0 for an event with no comments", async () => {
    const eventId = await insertEvent();
    expect(await countVisibleEventComments(eventId)).toBe(0);
  });
});

describe("getEventComments — authorProfileLinkable", () => {
  async function insertMember(
    id: string,
    profile: {
      profileVisibility?: "public" | "members" | "invisible";
      banned?: boolean;
    } = {},
  ) {
    await db.insert(user).values({
      id,
      name: `User ${id}`,
      email: `${id}@example.com`,
      ...profile,
    });
    await insertCredentialAccount(id);
  }

  async function linkableByAuthor(eventId: number, viewerId: string | null) {
    const comments = await getEventComments(eventId, viewerId);
    return Object.fromEntries(
      comments.map((c) => [c.authorId, c.authorProfileLinkable]),
    );
  }

  it("is true for public and members-only profiles when the viewer is signed in", async () => {
    await insertMember("viewer");
    await insertMember("pub", { profileVisibility: "public" });
    await insertMember("mem", { profileVisibility: "members" });
    const eventId = await insertEvent();
    await db.insert(eventComments).values([
      { eventId, userId: "pub", body: "a" },
      { eventId, userId: "mem", body: "b" },
    ]);

    expect(await linkableByAuthor(eventId, "viewer")).toEqual({
      pub: true,
      mem: true,
    });
  });

  it("is false for an invisible, deactivated, or unclaimed author", async () => {
    await insertMember("viewer");
    await insertMember("invisible", { profileVisibility: "invisible" });
    await insertMember("banned", { banned: true });
    await insertUser("ghost"); // no account or passkey
    const eventId = await insertEvent();
    await db.insert(eventComments).values([
      { eventId, userId: "invisible", body: "a" },
      { eventId, userId: "banned", body: "b" },
      { eventId, userId: "ghost", body: "c" },
    ]);

    expect(await linkableByAuthor(eventId, "viewer")).toEqual({
      invisible: false,
      banned: false,
      ghost: false,
    });
  });

  it("is true for the viewer's own comment even when their profile is invisible", async () => {
    await insertMember("me", { profileVisibility: "invisible" });
    const eventId = await insertEvent();
    await db.insert(eventComments).values({ eventId, userId: "me", body: "a" });

    expect(await linkableByAuthor(eventId, "me")).toEqual({ me: true });
  });

  it("is false for a logged-out viewer", async () => {
    await insertMember("pub", { profileVisibility: "public" });
    const eventId = await insertEvent();
    await db
      .insert(eventComments)
      .values({ eventId, userId: "pub", body: "a" });

    expect(await linkableByAuthor(eventId, null)).toEqual({ pub: false });
  });

  it("is false for a hidden comment", async () => {
    await insertMember("viewer");
    await insertMember("pub", { profileVisibility: "public" });
    const eventId = await insertEvent();
    await db.insert(eventComments).values({
      eventId,
      userId: "pub",
      body: "spam",
      moderationStatus: "hidden",
    });

    expect(await linkableByAuthor(eventId, "viewer")).toEqual({ pub: false });
  });
});

describe("getCommentThreadParticipants", () => {
  it("includes the root author and a direct reply's author", async () => {
    const eventId = await insertEvent();
    const rootAuthor = await insertUser("root");
    const replyAuthor = await insertUser("replier");
    const [root] = await db
      .insert(eventComments)
      .values({ eventId, userId: rootAuthor, body: "Top level" })
      .returning();
    const [reply] = await db
      .insert(eventComments)
      .values({
        eventId,
        userId: replyAuthor,
        body: "A reply",
        parentCommentId: root.id,
      })
      .returning();

    const participants = await getCommentThreadParticipants(eventId, reply.id);

    expect(participants.map((p) => p.userId).sort()).toEqual(
      [rootAuthor, replyAuthor].sort(),
    );
  });

  it("walks up to the thread root and includes every descendant's author", async () => {
    const eventId = await insertEvent();
    const rootAuthor = await insertUser("root");
    const midAuthor = await insertUser("mid");
    const siblingAuthor = await insertUser("sibling");
    const [root] = await db
      .insert(eventComments)
      .values({ eventId, userId: rootAuthor, body: "Top level" })
      .returning();
    const [mid] = await db
      .insert(eventComments)
      .values({
        eventId,
        userId: midAuthor,
        body: "A reply",
        parentCommentId: root.id,
      })
      .returning();
    await db.insert(eventComments).values({
      eventId,
      userId: siblingAuthor,
      body: "Another reply to the root",
      parentCommentId: root.id,
    });

    // Asking about `mid` (not the root itself) should still pull in every
    // participant of the whole thread, including a sibling reply's author.
    const participants = await getCommentThreadParticipants(eventId, mid.id);

    expect(participants.map((p) => p.userId).sort()).toEqual(
      [rootAuthor, midAuthor, siblingAuthor].sort(),
    );
  });

  it("excludes a hidden comment's author", async () => {
    const eventId = await insertEvent();
    const rootAuthor = await insertUser("root");
    const hiddenAuthor = await insertUser("hiddenAuthor");
    const [root] = await db
      .insert(eventComments)
      .values({ eventId, userId: rootAuthor, body: "Top level" })
      .returning();
    await db.insert(eventComments).values({
      eventId,
      userId: hiddenAuthor,
      body: "Hidden reply",
      parentCommentId: root.id,
      moderationStatus: "hidden",
    });

    const participants = await getCommentThreadParticipants(eventId, root.id);

    expect(participants.map((p) => p.userId)).toEqual([rootAuthor]);
  });

  it("returns an empty list for an unknown comment id", async () => {
    const eventId = await insertEvent();

    const participants = await getCommentThreadParticipants(eventId, 999999);

    expect(participants).toEqual([]);
  });
});
