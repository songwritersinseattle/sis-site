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
import * as repo from "~/lib/repositories/registrationTierFields.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

const field = (slug: string, sortOrder: number) => ({
  slug,
  label: slug,
  fieldType: "text" as const,
  sortOrder,
});

describe("registrationTierFields repository", () => {
  it("keeps each tier's fields apart", async () => {
    const s = await seedEventSetup();
    const tierId = s.attendee;
    await repo.insertRegistrationTierFields(db, [
      { tierId, ...field("b", 1) },
      { tierId, ...field("a", 0) },
      { tierId: s.performer, ...field("c", 5) },
    ]);

    const rows = await repo.listRegistrationTierFields(db, [tierId]);
    expect(rows.map((r) => r.slug)).toEqual(["a", "b"]);
    expect(await repo.findMaxRegistrationTierFieldSortOrder(db, tierId)).toBe(
      1,
    );

    await repo.deleteRegistrationTierField(db, rows[0].id);
    expect(
      await repo.listRegistrationTierFields(db, [tierId, s.performer]),
    ).toHaveLength(2);
  });
});
