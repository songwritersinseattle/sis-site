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
import { loader, action } from "~/routes/events/manage/registration";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  createContext: () => ({}),
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

vi.mock("~/lib/events/manageEventContext", () => ({
  manageEventContext: { _key: "manageEvent" },
}));

// Raising a capacity promotes people off the waitlist and emails them, which
// would otherwise go through the app's real mail transport.
const { mockSendWaitlistPromotion } = vi.hoisted(() => ({
  mockSendWaitlistPromotion: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));
vi.mock("~/lib/events/emails.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/events/emails.server")>()),
  sendWaitlistPromotion: mockSendWaitlistPromotion,
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { and, eq } from "drizzle-orm";
import { manageEventContext } from "~/lib/events/manageEventContext";
import { loadEvent } from "~/lib/events/loadEvent.server";
import {
  eventCategories,
  events,
  eventSeries,
  eventTierFields,
  eventTierSettings,
  registrationTiers,
  registrations,
} from "~/lib/db/schema";
import { insertEvent, insertUser } from "./testFixtures";
import { sendWaitlistPromotionNotificationJob } from "~/jobs/sendWaitlistPromotionNotification";
import { runJobInline } from "~/test/runJobInline";
import { eventTimes } from "~/test/events";

runJobInline(sendWaitlistPromotionNotificationJob);

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  mockSendWaitlistPromotion.mockClear();
});
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function makeArgs(opts: {
  eventId: number;
  request?: Request;
}): Promise<any> {
  const loaded = (await loadEvent(opts.eventId))!;
  const store = new Map<unknown, unknown>([
    [manageEventContext, { ...loaded, canManageGrants: true }],
  ]);
  return {
    params: { eventId: String(opts.eventId) },
    request: opts.request ?? new Request("http://localhost/"),
    context: { get: (key: unknown) => store.get(key) },
  };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/events/1/manage/registration", {
    method: "POST",
    body: formData,
  });
}

async function insertEventWithTier() {
  const event = await insertEvent();
  const series = (await db.query.eventSeries.findFirst({
    where: eq(eventSeries.id, event.seriesId!),
  }))!;
  const [tier] = await db
    .insert(registrationTiers)
    .values({
      categoryId: series.categoryId!,
      name: "Attendee",
      slug: "attendee",
    })
    .returning({ id: registrationTiers.id });
  return { event, series, tierId: tier.id };
}

async function findOverride(eventId: number, tierId: number) {
  return db.query.eventTierSettings.findFirst({
    where: and(
      eq(eventTierSettings.eventId, eventId),
      eq(eventTierSettings.tierId, tierId),
    ),
  });
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("registration loader", () => {
  it("indicates a standalone event has no series to inherit from", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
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
      })
      .returning();

    const result = await loader(await makeArgs({ eventId: event.id }));

    expect(result.hasSeries).toBe(false);
  });

  it("indicates a series-backed event has a series to inherit from", async () => {
    const event = await insertEvent();

    const result = await loader(await makeArgs({ eventId: event.id }));

    expect(result.hasSeries).toBe(true);
  });
});

// ── action: setTierCapacity ──────────────────────────────────────────────────

describe("registration action — setTierCapacity", () => {
  function post(fields: Record<string, string>) {
    return makePostRequest({ _action: "setTierCapacity", ...fields });
  }

  async function runAction(eventId: number, fields: Record<string, string>) {
    return action(await makeArgs({ eventId, request: post(fields) }));
  }

  it("stores a numeric limit for the event", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = await runAction(event.id, {
      tierId: String(tierId),
      mode: "limited",
      capacity: "25",
    });

    expect(result).toStrictEqual({ ok: true });
    expect(await findOverride(event.id, tierId)).toMatchObject({
      capacity: 25,
    });
  });

  it("promotes people off the waitlist when the new capacity opens room", async () => {
    const { event, tierId } = await insertEventWithTier();
    await insertUser("holder", "holder@example.com");
    await insertUser("waiting", "waiting@example.com");
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId, capacity: 1 });
    await db.insert(registrations).values({
      eventId: event.id,
      tierId,
      userId: "holder",
      status: "confirmed",
    });
    const [waiting] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId,
        userId: "waiting",
        status: "waitlisted",
      })
      .returning({ id: registrations.id });

    await runAction(event.id, {
      tierId: String(tierId),
      mode: "limited",
      capacity: "2",
    });

    const promoted = await db.query.registrations.findFirst({
      where: eq(registrations.id, waiting.id),
    });
    expect(promoted?.status).toBe("confirmed");
    expect(mockSendWaitlistPromotion).toHaveBeenCalledTimes(1);
  });

  it("stores an explicit unlimited override", async () => {
    const { event, tierId } = await insertEventWithTier();

    await runAction(event.id, {
      tierId: String(tierId),
      mode: "unlimited",
      capacity: "",
    });

    expect(await findOverride(event.id, tierId)).toMatchObject({
      capacity: null,
    });
  });

  it("clears the override when inheriting the series default", async () => {
    const { event, tierId } = await insertEventWithTier();
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId, capacity: 4 });

    await runAction(event.id, {
      tierId: String(tierId),
      mode: "inherit",
      capacity: "",
    });

    expect(await findOverride(event.id, tierId)).toBeUndefined();
  });

  it("rejects a capacity below 1", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = await runAction(event.id, {
      tierId: String(tierId),
      mode: "limited",
      capacity: "0",
    });

    expect(result).toStrictEqual({ error: "Enter a capacity of 1 or more" });
    expect(await findOverride(event.id, tierId)).toBeUndefined();
  });

  it("rejects an unrecognized mode", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = await runAction(event.id, {
      tierId: String(tierId),
      mode: "whatever",
      capacity: "",
    });

    expect(result).toStrictEqual({ error: "Invalid capacity settings" });
  });

  // tierId comes from the client, so a tier from some unrelated category
  // must not be writable through this event's page.
  it("rejects a tier that belongs to another category", async () => {
    const { event } = await insertEventWithTier();
    const [otherCategory] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    const [foreignTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: otherCategory.id,
        name: "Attendee",
        slug: "attendee",
      })
      .returning({ id: registrationTiers.id });

    const result = await runAction(event.id, {
      tierId: String(foreignTier.id),
      mode: "limited",
      capacity: "10",
    });

    expect(result).toStrictEqual({
      error: "That registration tier isn't part of this event",
    });
    expect(await findOverride(event.id, foreignTier.id)).toBeUndefined();
  });
});

// ── action: setTierRegistrationOpen ──────────────────────────────────────────

describe("registration action — setTierRegistrationOpen", () => {
  function post(fields: Record<string, string>) {
    return makePostRequest({ _action: "setTierRegistrationOpen", ...fields });
  }

  async function runAction(eventId: number, fields: Record<string, string>) {
    return action(await makeArgs({ eventId, request: post(fields) }));
  }

  it("closes registration for a tier", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = await runAction(event.id, {
      tierId: String(tierId),
      registrationOpen: "false",
    });

    expect(result).toStrictEqual({ ok: true });
    expect(await findOverride(event.id, tierId)).toMatchObject({
      registrationOpen: false,
    });
  });

  it("reopens registration for a tier without disturbing its capacity override", async () => {
    const { event, tierId } = await insertEventWithTier();
    await db.insert(eventTierSettings).values({
      eventId: event.id,
      tierId,
      capacity: 12,
      registrationOpen: false,
    });

    await runAction(event.id, {
      tierId: String(tierId),
      registrationOpen: "true",
    });

    expect(await findOverride(event.id, tierId)).toMatchObject({
      capacity: 12,
      registrationOpen: true,
    });
  });

  it("rejects a tier that belongs to another category", async () => {
    const { event } = await insertEventWithTier();
    const [otherCategory] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    const [foreignTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: otherCategory.id,
        name: "Attendee",
        slug: "attendee",
      })
      .returning({ id: registrationTiers.id });

    const result = await runAction(event.id, {
      tierId: String(foreignTier.id),
      registrationOpen: "false",
    });

    expect(result).toStrictEqual({
      error: "That registration tier isn't part of this event",
    });
    expect(await findOverride(event.id, foreignTier.id)).toBeUndefined();
  });
});

// ── action: setTierPrice ──────────────────────────────────────────────────────

describe("registration action — setTierPrice", () => {
  function post(fields: Record<string, string>) {
    return makePostRequest({ _action: "setTierPrice", ...fields });
  }

  async function runAction(eventId: number, fields: Record<string, string>) {
    return action(await makeArgs({ eventId, request: post(fields) }));
  }

  it("stores a price override in cents", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = await runAction(event.id, {
      tierId: String(tierId),
      mode: "override",
      priceDollars: "20",
    });

    expect(result).toStrictEqual({ ok: true });
    expect(await findOverride(event.id, tierId)).toMatchObject({
      price: 2000,
    });
  });

  it("stores an explicit free (zero) override, distinct from inherit", async () => {
    const { event, tierId } = await insertEventWithTier();

    await runAction(event.id, {
      tierId: String(tierId),
      mode: "override",
      priceDollars: "0",
    });

    expect(await findOverride(event.id, tierId)).toMatchObject({
      price: 0,
    });
  });

  it("clears the override when inheriting the series default", async () => {
    const { event, tierId } = await insertEventWithTier();
    await db
      .insert(eventTierSettings)
      .values({ eventId: event.id, tierId, price: 1000 });

    await runAction(event.id, {
      tierId: String(tierId),
      mode: "inherit",
      priceDollars: "",
    });

    expect(await findOverride(event.id, tierId)).toMatchObject({
      price: null,
    });
  });

  it("rejects a negative price", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = await runAction(event.id, {
      tierId: String(tierId),
      mode: "override",
      priceDollars: "-5",
    });

    expect(result).toStrictEqual({ error: "Enter a price of $0 or more" });
    expect(await findOverride(event.id, tierId)).toBeUndefined();
  });

  it("rejects an unrecognized mode", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = await runAction(event.id, {
      tierId: String(tierId),
      mode: "whatever",
      priceDollars: "",
    });

    expect(result).toStrictEqual({ error: "Invalid price settings" });
  });

  it("rejects a tier that belongs to another category", async () => {
    const { event } = await insertEventWithTier();
    const [otherCategory] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    const [foreignTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: otherCategory.id,
        name: "Attendee",
        slug: "attendee",
      })
      .returning({ id: registrationTiers.id });

    const result = await runAction(event.id, {
      tierId: String(foreignTier.id),
      mode: "override",
      priceDollars: "10",
    });

    expect(result).toStrictEqual({
      error: "That registration tier isn't part of this event",
    });
    expect(await findOverride(event.id, foreignTier.id)).toBeUndefined();
  });
});

// ── action: addEventTierField / deleteEventTierField ─────────────────────────

describe("registration action — addEventTierField / deleteEventTierField", () => {
  async function findFields(eventId: number, tierId: number) {
    return db
      .select()
      .from(eventTierFields)
      .where(
        and(
          eq(eventTierFields.eventId, eventId),
          eq(eventTierFields.tierId, tierId),
        ),
      );
  }

  function post(fields: Record<string, string>) {
    return makePostRequest({ _action: "addEventTierField", ...fields });
  }

  async function runAction(eventId: number, fields: Record<string, string>) {
    return action(await makeArgs({ eventId, request: post(fields) }));
  }

  it("adds a field with a slugified label to this event's own list for a tier", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = await runAction(event.id, {
      tierId: String(tierId),
      label: "Dietary Restrictions",
      description: "Anything we should know?",
      fieldType: "text",
      role: "",
      required: "false",
    });

    expect(result).toStrictEqual({ ok: true });
    const fields = await findFields(event.id, tierId);
    expect(fields).toMatchObject([
      {
        slug: "dietary-restrictions",
        label: "Dietary Restrictions",
        description: "Anything we should know?",
        fieldType: "text",
        role: null,
        required: false,
      },
    ]);
  });

  it("returns a validation error (not a 500) when label is missing", async () => {
    const { event, tierId } = await insertEventWithTier();

    const result = (await runAction(event.id, {
      tierId: String(tierId),
      label: "",
      description: "",
      fieldType: "text",
      role: "",
      required: "true",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    })) as any;

    expect(result.addFieldFormState).toBeDefined();
    expect(result.addFieldFormState.errors.length).toBeGreaterThan(0);
    expect(await findFields(event.id, tierId)).toHaveLength(0);
  });

  it("rejects a tier that belongs to another category", async () => {
    const { event } = await insertEventWithTier();
    const [otherCategory] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    const [foreignTier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: otherCategory.id,
        name: "Attendee",
        slug: "attendee",
      })
      .returning({ id: registrationTiers.id });

    const result = await runAction(event.id, {
      tierId: String(foreignTier.id),
      label: "Dietary Restrictions",
      description: "",
      fieldType: "text",
      role: "",
      required: "false",
    });

    expect(result).toStrictEqual({
      error: "That registration tier isn't part of this event",
    });
    expect(await findFields(event.id, foreignTier.id)).toHaveLength(0);
  });

  it("deletes a field by id", async () => {
    const { event, tierId } = await insertEventWithTier();
    await db.insert(eventTierFields).values({
      eventId: event.id,
      tierId,
      slug: "dietary",
      label: "Dietary restrictions",
    });
    const [field] = await findFields(event.id, tierId);

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "deleteEventTierField",
          id: String(field.id),
        }),
      }),
    );

    expect(result).toStrictEqual({ ok: true });
    expect(await findFields(event.id, tierId)).toHaveLength(0);
  });
});

// ── action: unknown _action ───────────────────────────────────────────────────

describe("registration action — unknown _action", () => {
  it("throws a 400 response", async () => {
    const event = await insertEvent();

    await expect(
      action(
        await makeArgs({
          eventId: event.id,
          request: makePostRequest({ _action: "bogus" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
