import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader, action } from "~/routes/admin/comments";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { eq } from "drizzle-orm";
import {
  eventCategories,
  eventComments,
  reports,
  events,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

let counter = 0;

async function insertUser(id?: string) {
  counter += 1;
  const userId = id ?? `user${counter}`;
  await db
    .insert(user)
    .values({ id: userId, name: userId, email: `${userId}@example.com` })
    .onConflictDoNothing();
  return userId;
}

async function insertEvent() {
  counter += 1;
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Open Mic", slug: `open-mic-${counter}` })
    .returning({ id: eventCategories.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      title: "Test Night",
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

async function insertReportedComment(body = "Spam") {
  const authorId = await insertUser();
  const reporterId = await insertUser();
  const eventId = await insertEvent();
  const [comment] = await db
    .insert(eventComments)
    .values({ eventId, userId: authorId, body })
    .returning();
  await db.insert(reports).values({
    kind: "event_comment",
    eventCommentId: comment.id,
    reporterId,
    reason: "Spam",
  });
  return { comment, authorId, reporterId };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/admin/events/comments", {
    method: "POST",
    body: formData,
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(request: Request): any {
  return { request, params: {}, context: new Map() };
}

describe("admin/comments loader", () => {
  it("returns reported comments", async () => {
    const { comment } = await insertReportedComment("Buy stuff now");

    const result = await loader();

    expect(result.reportedComments).toHaveLength(1);
    expect(result.reportedComments[0]).toMatchObject({
      commentId: comment.id,
      body: "Buy stuff now",
    });
  });

  it("returns nothing when there are no reports", async () => {
    const result = await loader();

    expect(result.reportedComments).toEqual([]);
  });
});

describe("admin/comments action", () => {
  it("deletes (hides) a comment and resolves its reports", async () => {
    const { comment } = await insertReportedComment();

    const result = await action(
      makeArgs(
        makePostRequest({ _action: "delete", commentId: String(comment.id) }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(updated?.moderationStatus).toBe("hidden");
  });

  it("edits a comment's body", async () => {
    const { comment } = await insertReportedComment("Original");

    const result = await action(
      makeArgs(
        makePostRequest({
          _action: "edit",
          commentId: String(comment.id),
          body: "Cleaned up by admin",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(updated?.body).toBe("Cleaned up by admin");
  });

  it("returns an error for an empty edit", async () => {
    const { comment } = await insertReportedComment("Original");

    const result = await action(
      makeArgs(
        makePostRequest({
          _action: "edit",
          commentId: String(comment.id),
          body: "   ",
        }),
      ),
    );

    expect(result).toEqual({ error: "Comment can't be empty" });
  });

  it("dismisses a report without changing the comment", async () => {
    const { comment } = await insertReportedComment("Fine actually");

    const result = await action(
      makeArgs(
        makePostRequest({ _action: "dismiss", commentId: String(comment.id) }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(updated?.body).toBe("Fine actually");
    expect(updated?.moderationStatus).toBe("visible");
    expect((await loader()).reportedComments).toEqual([]);
  });

  it("throws a 400 for an unrecognized action", async () => {
    await expect(
      action(makeArgs(makePostRequest({ _action: "bogus" }))),
    ).rejects.toMatchObject({ status: 400 });
  });
});
