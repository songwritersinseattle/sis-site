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
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  getReportedComments,
  getReportSummaryForEvent,
  deleteReportedComment,
  editReportedComment,
  dismissCommentReports,
} from "~/lib/events/commentModeration.server";
import {
  eventCategories,
  eventComments,
  reports,
  events,
  user,
} from "~/lib/db/schema";
import { eventTimes } from "~/test/events";
import { reportTarget } from "~/lib/reports.server";

const reportComment = ({
  commentId,
  reporterId,
  reason,
}: {
  commentId: number;
  reporterId: string;
  reason?: string;
}) => reportTarget({ kind: "event_comment", commentId }, reporterId, reason);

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

async function insertComment(eventId: number, userId: string, body = "Spam") {
  const [comment] = await db
    .insert(eventComments)
    .values({ eventId, userId, body })
    .returning();
  return comment;
}

describe("reporting a comment", () => {
  it("records a report", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);

    const result = await reportComment({
      commentId: comment.id,
      reporterId,
      reason: "Spam",
    });

    expect(result).toEqual({ ok: true, isNew: true });
    const rows = await db
      .select()
      .from(reports)
      .where(eq(reports.eventCommentId, comment.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      reporterId,
      reason: "Spam",
      resolved: false,
    });
  });

  it("is idempotent for a second report from the same user", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);

    await reportComment({ commentId: comment.id, reporterId });
    const result = await reportComment({ commentId: comment.id, reporterId });

    expect(result).toEqual({ ok: true, isNew: false });
    const rows = await db
      .select()
      .from(reports)
      .where(eq(reports.eventCommentId, comment.id));
    expect(rows).toHaveLength(1);
  });

  it("rejects reporting your own comment", async () => {
    const authorId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);

    const result = await reportComment({
      commentId: comment.id,
      reporterId: authorId,
    });

    expect(result).toEqual({ error: "You can't report your own comment" });
  });

  it("rejects a report for an unknown comment", async () => {
    const reporterId = await insertUser();

    const result = await reportComment({ commentId: 999999, reporterId });

    expect(result).toEqual({ error: "Comment not found" });
  });
});

describe("getReportedComments", () => {
  it("returns a comment with an unresolved report", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId, "Buy stuff now");
    await reportComment({
      commentId: comment.id,
      reporterId,
      reason: "Spam",
    });

    const queue = await getReportedComments();

    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({
      commentId: comment.id,
      body: "Buy stuff now",
      authorId,
      eventId,
      eventTitle: "Test Night",
      reportCount: 1,
      reasons: ["Spam"],
    });
  });

  it("aggregates multiple reports on the same comment", async () => {
    const authorId = await insertUser();
    const reporter1 = await insertUser();
    const reporter2 = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);
    await reportComment({
      commentId: comment.id,
      reporterId: reporter1,
      reason: "Spam",
    });
    await reportComment({
      commentId: comment.id,
      reporterId: reporter2,
      reason: "Harassment",
    });

    const queue = await getReportedComments();

    expect(queue).toHaveLength(1);
    expect(queue[0].reportCount).toBe(2);
    expect(queue[0].reasons.sort()).toEqual(["Harassment", "Spam"].sort());
  });

  it("excludes a comment whose reports are all resolved", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);
    await reportComment({ commentId: comment.id, reporterId });
    await dismissCommentReports(comment.id);

    const queue = await getReportedComments();

    expect(queue).toEqual([]);
  });
});

describe("deleteReportedComment", () => {
  it("hides the comment and resolves its reports", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);
    await reportComment({ commentId: comment.id, reporterId });

    await deleteReportedComment(comment.id);

    const updated = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(updated?.moderationStatus).toBe("hidden");
    expect(await getReportedComments()).toEqual([]);
  });
});

describe("editReportedComment", () => {
  it("updates the body and resolves reports", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId, "Original");
    await reportComment({ commentId: comment.id, reporterId });

    const result = await editReportedComment(comment.id, "Edited by admin");

    expect(result).toEqual({ ok: true });
    const updated = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(updated?.body).toBe("Edited by admin");
    expect(await getReportedComments()).toEqual([]);
  });

  it("rejects an empty body", async () => {
    const authorId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId, "Original");

    const result = await editReportedComment(comment.id, "   ");

    expect(result).toEqual({ error: "Comment can't be empty" });
    const unchanged = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(unchanged?.body).toBe("Original");
  });
});

describe("getReportSummaryForEvent", () => {
  it("summarizes an unresolved report for a comment on that event", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);
    await reportComment({
      commentId: comment.id,
      reporterId,
      reason: "Spam",
    });

    const summary = await getReportSummaryForEvent(eventId);

    expect(summary.get(comment.id)).toEqual({
      reportCount: 1,
      reasons: ["Spam"],
      authorBanned: false,
    });
  });

  it("aggregates multiple reports on the same comment", async () => {
    const authorId = await insertUser();
    const reporter1 = await insertUser();
    const reporter2 = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);
    await reportComment({
      commentId: comment.id,
      reporterId: reporter1,
      reason: "Spam",
    });
    await reportComment({
      commentId: comment.id,
      reporterId: reporter2,
      reason: "Harassment",
    });

    const summary = await getReportSummaryForEvent(eventId);

    const entry = summary.get(comment.id)!;
    expect(entry.reportCount).toBe(2);
    expect(entry.reasons.sort()).toEqual(["Harassment", "Spam"].sort());
  });

  it("reflects the author's suspended status", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);
    await reportComment({ commentId: comment.id, reporterId });
    await db.update(user).set({ banned: true }).where(eq(user.id, authorId));

    const summary = await getReportSummaryForEvent(eventId);

    expect(summary.get(comment.id)?.authorBanned).toBe(true);
  });

  it("omits a comment whose reports are all resolved", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);
    await reportComment({ commentId: comment.id, reporterId });
    await dismissCommentReports(comment.id);

    const summary = await getReportSummaryForEvent(eventId);

    expect(summary.has(comment.id)).toBe(false);
  });

  it("omits a comment reported on a different event", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const otherEventId = await insertEvent();
    const comment = await insertComment(eventId, authorId);
    await reportComment({ commentId: comment.id, reporterId });

    const summary = await getReportSummaryForEvent(otherEventId);

    expect(summary.size).toBe(0);
  });
});

describe("dismissCommentReports", () => {
  it("resolves reports without changing the comment", async () => {
    const authorId = await insertUser();
    const reporterId = await insertUser();
    const eventId = await insertEvent();
    const comment = await insertComment(eventId, authorId, "Fine actually");
    await reportComment({ commentId: comment.id, reporterId });

    await dismissCommentReports(comment.id);

    const unchanged = await db.query.eventComments.findFirst({
      where: eq(eventComments.id, comment.id),
    });
    expect(unchanged?.body).toBe("Fine actually");
    expect(unchanged?.moderationStatus).toBe("visible");
    expect(await getReportedComments()).toEqual([]);
  });
});
