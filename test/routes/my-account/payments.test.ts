import { vi, describe, it, expect } from "vitest";
import { userContext } from "~/lib/auth-context";
import { loader } from "~/routes/my-account/payments";

vi.mock("react-router", () => ({
  // auth-context.ts calls this at module load time to mint userContext /
  // sessionContext keys — a plain object is all a test needs it to be.
  createContext: () => ({}),
}));

vi.mock("~/components/Box", () => ({ Box: () => null }));

// ── db setup ─────────────────────────────────────────────────────────────────

import { user as userTable } from "~/lib/db/authSchema";
import {
  eventCategories,
  events,
  payments,
  registrationTiers,
  registrations,
} from "~/lib/db/schema";
import { db, setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";
import { beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// requireAuthMiddleware (tested in auth-middleware.test.ts) is what actually
// enforces "must be logged in" for this route in production — it runs on
// the parent layout before the loader below ever gets a chance to.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(userId = "u1"): any {
  const context = new Map();
  context.set(userContext, { id: userId });
  return {
    request: new Request("http://localhost/my-account/payments"),
    params: {},
    context,
  };
}

describe("my-account/payments loader", () => {
  it("returns the current user's payments", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic" })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({ categoryId: category.id, name: "Attendee", slug: "attendee" })
      .returning({ id: registrationTiers.id });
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
        title: "Standalone Event",
      })
      .returning({ id: events.id });
    const [registration] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "u1",
        status: "confirmed",
      })
      .returning({ id: registrations.id });
    await db.insert(payments).values({
      registrationId: registration.id,
      stripePaymentIntentId: "pi_test_1",
      amount: 1000,
      status: "succeeded",
    });

    const result = await loader(makeArgs());

    expect(result.payments).toHaveLength(1);
    expect(result.payments[0]).toMatchObject({
      title: "Standalone Event",
      tierName: "Attendee",
      amount: 1000,
      status: "succeeded",
    });
  });

  it("returns an empty list when the user has no payments", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await loader(makeArgs());

    expect(result.payments).toEqual([]);
  });
});
