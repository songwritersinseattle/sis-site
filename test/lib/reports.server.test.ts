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
  insertTestUser,
} from "~/test/db";

vi.mock("~/lib/events/emails.server", () => ({
  sendReportedNotification: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

import { eventTimes } from "~/test/events";
import {
  classifiedAds,
  classifiedCategories,
  eventCategories,
  eventComments,
  events,
  reports,
  user,
  userRoles,
} from "~/lib/db/schema";
import {
  getUnresolvedReports,
  hasViewerReported,
  notifyReported,
  reportTarget,
  resolveReports,
  submitReport,
  type ReportTarget,
} from "~/lib/reports.server";
import { sendReportedNotification } from "~/lib/events/emails.server";
import { setNotificationEnabled } from "~/lib/notifications.server";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

let categoryCounter = 0;

async function insertAd() {
  const posterId = await insertTestUser();
  categoryCounter += 1;
  const [category] = await db
    .insert(classifiedCategories)
    .values({ name: `Gear ${categoryCounter}` })
    .returning({ id: classifiedCategories.id });
  const [ad] = await db
    .insert(classifiedAds)
    .values({
      posterId,
      categoryId: category.id,
      title: "Wanted: bass",
      description: "x",
    })
    .returning({ id: classifiedAds.id });
  return { adId: ad.id, posterId, target: adTarget(ad.id) };
}

const adTarget = (adId: number): ReportTarget => ({
  kind: "classified_ad",
  adId,
});

async function insertAdmin() {
  await db.insert(user).values({
    id: "admin",
    name: "admin",
    email: "admin@example.com",
  });
  await db.insert(userRoles).values({ userId: "admin", role: "superadmin" });
}

describe("reportTarget", () => {
  it("records a report from another member", async () => {
    const { adId, target } = await insertAd();
    const reporterId = await insertTestUser();

    const result = await reportTarget(target, reporterId, "  Spam  ");

    expect(result).toEqual({ ok: true, isNew: true });
    const [report] = await db.select().from(reports);
    expect(report).toMatchObject({
      kind: "classified_ad",
      classifiedAdId: adId,
      reporterId,
      reason: "Spam",
      resolved: false,
    });
  });

  it("can report an ad in any status", async () => {
    const { target } = await insertAd();
    await db.update(classifiedAds).set({ status: "expired" });
    expect(await reportTarget(target, await insertTestUser())).toEqual({
      ok: true,
      isNew: true,
    });
  });

  it("treats a repeat report from the same member as already reported", async () => {
    const { target } = await insertAd();
    const reporterId = await insertTestUser();
    await reportTarget(target, reporterId);

    expect(await reportTarget(target, reporterId)).toEqual({
      ok: true,
      isNew: false,
    });
    expect(await db.select().from(reports)).toHaveLength(1);
  });

  it("counts reports from different members separately", async () => {
    const { target } = await insertAd();
    await reportTarget(target, await insertTestUser());
    await reportTarget(target, await insertTestUser());
    expect(await db.select().from(reports)).toHaveLength(2);
  });

  it("won't let an owner report their own content", async () => {
    const { posterId, target } = await insertAd();
    expect(await reportTarget(target, posterId)).toEqual({
      error: "You can't report your own ad",
    });
    expect(await db.select().from(reports)).toHaveLength(0);
  });

  it("errors for a target that doesn't exist", async () => {
    expect(await reportTarget(adTarget(9999), await insertTestUser())).toEqual({
      error: "Ad not found",
    });
  });

  it("removes a target's reports when the target is deleted", async () => {
    const { adId, target } = await insertAd();
    await reportTarget(target, await insertTestUser());
    await db.delete(classifiedAds).where(eq(classifiedAds.id, adId));
    expect(await db.select().from(reports)).toHaveLength(0);
  });
});

describe("reports table constraints", () => {
  it("rejects a report whose target column doesn't match its kind", async () => {
    const reporterId = await insertTestUser();
    await expect(
      db.insert(reports).values({ kind: "classified_ad", reporterId }),
    ).rejects.toMatchObject({
      cause: { constraint: "reports_target_matches_kind" },
    });
  });
});

describe("hasViewerReported", () => {
  it("is true only for a member who reported it", async () => {
    const { target } = await insertAd();
    const reporterId = await insertTestUser();
    const other = await insertTestUser();
    await reportTarget(target, reporterId);

    expect(await hasViewerReported(target, reporterId, db)).toBe(true);
    expect(await hasViewerReported(target, other, db)).toBe(false);
  });
});

describe("getUnresolvedReports", () => {
  it("is empty when nothing has been reported", async () => {
    expect(await getUnresolvedReports("classified_ad", db)).toEqual([]);
  });

  it("collapses reports of one target into a single entry, oldest first", async () => {
    const first = await insertAd();
    const second = await insertAd();
    await db.insert(user).values([
      { id: "r1", name: "Rita", email: "r1@example.com" },
      { id: "r2", name: "Ravi", email: "r2@example.com" },
    ]);
    await reportTarget(second.target, "r1", "spam");
    await reportTarget(first.target, "r1");
    await reportTarget(second.target, "r2", "scam");

    expect(await getUnresolvedReports("classified_ad", db)).toEqual([
      {
        target: second.target,
        reportCount: 2,
        reasons: ["spam", "scam"],
        reporterNames: ["Rita", "Ravi"],
        firstReportedAt: expect.any(Date),
      },
      {
        target: first.target,
        reportCount: 1,
        reasons: [],
        reporterNames: ["Rita"],
        firstReportedAt: expect.any(Date),
      },
    ]);
  });

  it("leaves out resolved reports", async () => {
    const { target } = await insertAd();
    await reportTarget(target, await insertTestUser());
    await resolveReports(target, db);
    expect(await getUnresolvedReports("classified_ad", db)).toEqual([]);
  });
});

describe("resolveReports", () => {
  it("resolves only the reports of that target", async () => {
    const a = await insertAd();
    const b = await insertAd();
    const reporterId = await insertTestUser();
    await reportTarget(a.target, reporterId);
    await reportTarget(b.target, reporterId);

    await resolveReports(a.target, db);

    const rows = await db.select().from(reports);
    expect(
      Object.fromEntries(rows.map((r) => [r.classifiedAdId, r.resolved])),
    ).toEqual({ [a.adId]: true, [b.adId]: false });
  });
});

describe("notifyReported", () => {
  it("emails superadmins, describing what was reported", async () => {
    const { target } = await insertAd();
    const reporterId = await insertTestUser();
    await insertAdmin();
    vi.mocked(sendReportedNotification).mockClear();

    await notifyReported(target, reporterId, "spam");

    expect(sendReportedNotification).toHaveBeenCalledTimes(1);
    expect(sendReportedNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: "admin@example.com" }),
      expect.objectContaining({ id: reporterId }),
      {
        subject: "Classified ad reported",
        description: 'the classified ad "Wanted: bass"',
        url: "/admin/classifieds/reports",
        ctaLabel: "Review in moderation queue",
      },
      "spam",
    );
  });

  it("sends nothing to an admin who opted out", async () => {
    const { target } = await insertAd();
    const reporterId = await insertTestUser();
    await insertAdmin();
    await setNotificationEnabled("admin", "classifiedAdReported", false);
    vi.mocked(sendReportedNotification).mockClear();

    await notifyReported(target, reporterId, null);

    expect(sendReportedNotification).not.toHaveBeenCalled();
  });
});

describe("notifyReported for event comments", () => {
  it("quotes the comment and names the event", async () => {
    const authorId = await insertTestUser();
    const reporterId = await insertTestUser();
    await insertAdmin();
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic-reports" })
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
      .returning({ id: events.id });
    const [comment] = await db
      .insert(eventComments)
      .values({ eventId: event.id, userId: authorId, body: "Buy my stuff" })
      .returning({ id: eventComments.id });
    vi.mocked(sendReportedNotification).mockClear();

    await notifyReported(
      { kind: "event_comment", commentId: comment.id },
      reporterId,
      "spam",
    );

    expect(sendReportedNotification).toHaveBeenCalledWith(
      expect.objectContaining({ email: "admin@example.com" }),
      expect.objectContaining({ id: reporterId }),
      {
        subject: "Comment reported: Test Night",
        description: 'a comment on "Test Night"',
        url: "/admin/events/comments",
        ctaLabel: "Review in moderation queue",
        quote: "Buy my stuff",
      },
      "spam",
    );
  });
});

describe("submitReport", () => {
  it("records the report and emails admins once", async () => {
    const { target } = await insertAd();
    const reporterId = await insertTestUser();
    await insertAdmin();
    vi.mocked(sendReportedNotification).mockClear();

    expect(await submitReport(target, reporterId, "spam")).toEqual({
      ok: true,
      isNew: true,
    });
    expect(await submitReport(target, reporterId, "spam")).toEqual({
      ok: true,
      isNew: false,
    });

    expect(await db.select().from(reports)).toHaveLength(1);
    expect(sendReportedNotification).toHaveBeenCalledTimes(1);
  });

  it("emails nobody when the report is refused", async () => {
    const { posterId, target } = await insertAd();
    await insertAdmin();
    vi.mocked(sendReportedNotification).mockClear();

    expect(await submitReport(target, posterId, null)).toEqual({
      error: "You can't report your own ad",
    });
    expect(sendReportedNotification).not.toHaveBeenCalled();
  });

  it("still records the report if the email fails", async () => {
    const { target } = await insertAd();
    const reporterId = await insertTestUser();
    await insertAdmin();
    vi.mocked(sendReportedNotification).mockRejectedValueOnce(
      new Error("SES down"),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await submitReport(target, reporterId, null)).toEqual({
      ok: true,
      isNew: true,
    });
    expect(await db.select().from(reports)).toHaveLength(1);
    log.mockRestore();
  });
});
