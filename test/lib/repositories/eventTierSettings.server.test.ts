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
import * as repo from "~/lib/repositories/eventTierSettings.server";
import { seedEventSetup } from "./eventSetupFixtures";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("eventTierSettings repository", () => {
  it("upserts, updates and deletes one event's row", async () => {
    const s = await seedEventSetup();
    const { eventId, otherEventId, attendee } = s;
    const values = { eventId, tierId: attendee, capacity: 20 };

    await repo.upsertEventTierSetting(db, values, { capacity: 20 });
    await repo.upsertEventTierSetting(
      db,
      { ...values, capacity: 99, price: 500 },
      { price: 500 },
    );
    await repo.upsertEventTierSetting(
      db,
      { ...values, eventId: otherEventId },
      { capacity: 20 },
    );
    expect(
      await repo.findEventTierSetting(db, eventId, attendee),
    ).toMatchObject({ capacity: 20, price: 500 });

    await repo.updateEventTierSetting(db, eventId, attendee, {
      capacity: null,
    });
    expect(await repo.listSettingsOfEvent(db, eventId)).toMatchObject([
      { capacity: null },
    ]);

    await repo.deleteEventTierSetting(db, eventId, attendee);
    expect(
      await repo.listEventTierSettings(db, [eventId, otherEventId], [attendee]),
    ).toMatchObject([{ eventId: otherEventId, capacity: 20 }]);
  });
});
