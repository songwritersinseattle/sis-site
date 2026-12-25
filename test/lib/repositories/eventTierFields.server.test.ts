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
import * as repo from "~/lib/repositories/eventTierFields.server";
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

describe("eventTierFields repository", () => {
  it("scopes fields to the event and tier", async () => {
    const s = await seedEventSetup();
    const common = { eventId: s.eventId, tierId: s.attendee };
    await repo.insertEventTierFields(db, [
      { ...common, ...field("b", 1) },
      { ...common, ...field("a", 0) },
      { ...common, eventId: s.otherEventId, ...field("c", 5) },
    ]);

    const rows = await repo.listEventTierFields(db, s.eventId, [s.attendee]);
    expect(rows.map((r) => r.slug)).toEqual(["a", "b"]);
    expect(
      await repo.listFieldsAcrossEvents(
        db,
        [s.eventId, s.otherEventId],
        [s.attendee],
      ),
    ).toHaveLength(3);
    expect(await repo.listTierIdsWithEventFields(db, s.eventId)).toEqual([
      { tierId: s.attendee },
      { tierId: s.attendee },
    ]);
    expect(
      await repo.findMaxEventTierFieldSortOrder(db, s.eventId, s.attendee),
    ).toBe(1);

    await repo.deleteEventTierField(db, rows[0].id);
    expect(
      await repo.listEventTierFields(db, s.eventId, [s.attendee]),
    ).toHaveLength(1);
  });
});
