import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import * as repo from "~/lib/repositories/reports.server";
import { seedMessaging } from "./messagingFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("reports repository", () => {
  it("finds, lists and resolves reports about one target", async () => {
    const s = await seedMessaging();
    const ad = { kind: "classified_ad" as const, adId: s.adId };
    await repo.insertReport(db, {
      kind: "classified_ad",
      classifiedAdId: s.adId,
      reporterId: "bob",
    });
    await repo.insertReport(db, {
      kind: "message",
      messageId: s.messageId,
      reporterId: "ann",
    });

    expect(await repo.findReportByReporter(db, ad, "bob")).toBeDefined();
    expect(await repo.findReportByReporter(db, ad, "ann")).toBeUndefined();
    expect(
      await repo.listMessageIdsReportedBy(db, "ann", s.conversationId),
    ).toEqual([{ messageId: s.messageId }]);
    expect(await repo.listCommentIdsReportedBy(db, "ann", -1)).toEqual([]);
    expect(await repo.listOpenCommentReportsOfEvent(db, -1)).toEqual([]);

    await repo.resolveReportsAbout(db, ad);
    expect(
      await repo.listOpenReports(db, ["classified_ad", "message"]),
    ).toMatchObject([{ reporterName: "ann" }]);
  });
});
