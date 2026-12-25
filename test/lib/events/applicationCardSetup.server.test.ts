import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import {
  eventCategories,
  events,
  registrationRequests,
  registrationTiers,
  user,
} from "~/lib/db/schema";
import { startApplicationCardSetup } from "~/lib/events/applicationCardSetup.server";
import { eventTimes } from "~/test/events";
import { defineAbilitiesFor } from "~/lib/abilities";

// What a signed-in member with no special roles is handed by the route.
const memberAbility = (id: string) => defineAbilitiesFor({ id, roles: [] });

const createCustomer = vi.fn<() => Promise<{ id: string }>>(async () => ({
  id: "cus_new",
}));
const createSetupIntent = vi.fn<
  () => Promise<{ id: string; client_secret: string }>
>(async () => ({ id: "seti_1", client_secret: "seti_secret_1" }));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({
    customers: { create: createCustomer },
    setupIntents: { create: createSetupIntent },
  }),
}));

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  createCustomer.mockClear();
  createSetupIntent.mockClear();
});
afterEach(rollbackDb);

async function insertRequest(opts: {
  userId: string | null;
  status?: "pending" | "withdrawn";
}) {
  if (opts.userId) {
    await db.insert(user).values({
      id: opts.userId,
      name: opts.userId,
      email: `${opts.userId}@example.com`,
    });
  }
  const [category] = await db
    .insert(eventCategories)
    .values({ name: "Showcase", slug: "showcase" })
    .returning({ id: eventCategories.id });
  const [tier] = await db
    .insert(registrationTiers)
    .values({ categoryId: category.id, name: "Performer", slug: "performer" })
    .returning({ id: registrationTiers.id });
  const [event] = await db
    .insert(events)
    .values({
      categoryId: category.id,
      originalDate: "2999-01-01",
      ...eventTimes({
        date: "2999-01-01",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
      title: "Test Event",
    })
    .returning({ id: events.id });
  const [request] = await db
    .insert(registrationRequests)
    .values({
      eventId: event.id,
      tierId: tier.id,
      userId: opts.userId,
      status: opts.status ?? "pending",
    })
    .returning({ id: registrationRequests.id });
  return request.id;
}

describe("startApplicationCardSetup", () => {
  it("starts a SetupIntent for the applicant's own pending application", async () => {
    const requestId = await insertRequest({ userId: "u1" });

    const result = await startApplicationCardSetup(
      requestId,
      memberAbility("u1"),
    );

    expect(result).toEqual({
      ok: true,
      clientSecret: "seti_secret_1",
      setupIntentId: "seti_1",
    });
    expect(createSetupIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_new",
        metadata: { requestId: String(requestId) },
      }),
    );
  });

  it("refuses another member's application and starts nothing", async () => {
    const requestId = await insertRequest({ userId: "u1" });

    const result = await startApplicationCardSetup(
      requestId,
      memberAbility("u2"),
    );

    expect(result).toEqual({ error: "Not authorized" });
    expect(createSetupIntent).not.toHaveBeenCalled();
  });

  it("refuses an application that has no user", async () => {
    const requestId = await insertRequest({ userId: null });

    const result = await startApplicationCardSetup(
      requestId,
      memberAbility("u1"),
    );

    expect(result).toEqual({ error: "Not authorized" });
    expect(createSetupIntent).not.toHaveBeenCalled();
  });

  it("refuses an application that is no longer pending", async () => {
    const requestId = await insertRequest({
      userId: "u1",
      status: "withdrawn",
    });

    const result = await startApplicationCardSetup(
      requestId,
      memberAbility("u1"),
    );

    expect(result).toEqual({
      error: "This application is no longer pending",
    });
  });

  it("returns an error for an application that does not exist", async () => {
    const result = await startApplicationCardSetup(999999, memberAbility("u1"));

    expect(result).toEqual({ error: "Application not found" });
  });
});
