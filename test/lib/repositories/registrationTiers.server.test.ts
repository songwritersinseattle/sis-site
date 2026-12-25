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
import * as repo from "~/lib/repositories/registrationTiers.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const slugs = (rows: { slug: string }[]) => rows.map((r) => r.slug);

describe("registrationTiers repository", () => {
  it("finds and lists tiers by category and flags", async () => {
    const s = await seedEventSetup();

    expect((await repo.findTierById(db, s.attendee))?.slug).toBe("attendee");
    expect((await repo.findTierBySlug(db, s.categoryId, "performer"))?.id).toBe(
      s.performer,
    );
    expect(slugs(await repo.listTiersOfCategory(db, s.categoryId))).toEqual([
      "performer",
      "attendee",
    ]);
    expect(
      slugs(await repo.listPublicTiersOfCategory(db, s.categoryId)),
    ).toEqual(["attendee"]);
    expect(
      slugs(await repo.listApprovalTiersOfCategory(db, s.categoryId)),
    ).toEqual(["performer"]);
    expect(slugs(await repo.listNameShowingTiers(db, [s.categoryId]))).toEqual([
      "attendee",
    ]);
    expect(
      slugs(await repo.listTiersBySlug(db, "attendee", [s.categoryId])),
    ).toEqual(["attendee"]);
    expect(await repo.findMaxTierSortOrder(db, s.categoryId)).toBe(1);
    expect(await repo.findMaxTierSortOrder(db, -1)).toBeNull();
  });

  it("inserts, updates and deletes one tier", async () => {
    const s = await seedEventSetup();

    await repo.insertTier(db, {
      categoryId: s.categoryId,
      name: "Crew",
      slug: "crew",
      sortOrder: 2,
    });
    await repo.updateTier(db, s.attendee, { name: "Audience" });
    await repo.deleteTier(db, s.performer);

    expect(
      (await repo.listTiersOfCategory(db, s.categoryId)).map((t) => t.name),
    ).toEqual(["Audience", "Crew"]);
  });
});
