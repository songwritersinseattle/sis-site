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
import { loader, action } from "~/routes/events/manage/edit";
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
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

vi.mock("~/components/Button", () => ({ Button: () => null }));
vi.mock("~/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
}));

vi.mock("~/lib/events/manageEventContext", () => ({
  manageEventContext: { _key: "manageEvent" },
}));

const createRefund = vi.fn<() => Promise<{ id: string }>>(async () => ({
  id: "re_test_1",
}));
vi.mock("~/lib/stripe.server", () => ({
  getStripeClient: () => ({ refunds: { create: createRefund } }),
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { eq } from "drizzle-orm";
import { manageEventContext } from "~/lib/events/manageEventContext";
import { userContext } from "~/lib/auth-context";
import { insertBlob } from "~/test/attachments";
import { getAttachmentUrls } from "~/lib/attachments.server";
import { fileStore } from "~/test/storage";
import { loadEvent } from "~/lib/events/loadEvent.server";
import {
  categoryFields,
  eventCategories,
  events,
  payments,
  registrationTiers,
  registrations,
} from "~/lib/db/schema";
import { insertEvent, insertUser } from "./testFixtures";
import { eventTimes } from "~/test/events";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => createRefund.mockClear());
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function makeArgs(opts: {
  eventId: number;
  request?: Request;
  userId?: string;
}): Promise<any> {
  const loaded = (await loadEvent(opts.eventId))!;
  const store = new Map<unknown, unknown>([
    [manageEventContext, { ...loaded, canManageGrants: true }],
    [userContext, { id: opts.userId ?? "u1" }],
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
  return new Request("http://localhost/events/1/manage", {
    method: "POST",
    body: formData,
  });
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("edit loader", () => {
  it("returns the event and effective info from manageEventContext", async () => {
    const event = await insertEvent();

    const result = await loader(await makeArgs({ eventId: event.id }));

    expect(result.event.id).toBe(event.id);
  });

  // A standalone event has no series to reach a category through — it
  // carries its own categoryId, and the page has to resolve fields from it.
  it("resolves category fields from a standalone event's own category", async () => {
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Workshop", slug: "workshop" })
      .returning({ id: eventCategories.id });
    await db.insert(categoryFields).values({
      categoryId: category.id,
      slug: "equipment",
      label: "Equipment",
    });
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
        title: "Songwriter Meetup",
      })
      .returning();

    const result = await loader(await makeArgs({ eventId: event.id }));

    expect(result.categoryFields.map((f) => f.slug)).toStrictEqual([
      "equipment",
    ]);
  });
});

// ── action: updateEvent ───────────────────────────────────────────────────────

describe("edit action — updateEvent", () => {
  it("writes commentsEnabled alongside the rest of the event details", async () => {
    const event = await insertEvent();

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "updateEvent",
          title: "New Title",
          description: "",
          startTime: "19:00",
          endTime: "21:00",
          location: "null",
          commentsEnabled: "false",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.commentsEnabled).toBe(false);
  });

  it("saves the time zone and recomputes the event's instants", async () => {
    const event = await insertEvent();

    await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "updateEvent",
          title: "New Title",
          description: "",
          startTime: "19:00",
          endTime: "21:00",
          location: "null",
          timeZone: "America/New_York",
        }),
      }),
    );

    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.timeZone).toBe("America/New_York");
    // 19:00 EDT on 2026-06-13.
    expect(updated?.startsAt?.toISOString()).toBe("2026-06-13T23:00:00.000Z");
  });

  it("leaves the stored time zone alone when the field isn't submitted", async () => {
    const event = await insertEvent();
    await db
      .update(events)
      .set({ timeZone: "Asia/Tokyo" })
      .where(eq(events.id, event.id));

    await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "updateEvent",
          title: "New Title",
          description: "",
          startTime: "19:00",
          endTime: "21:00",
          location: "null",
        }),
      }),
    );

    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.timeZone).toBe("Asia/Tokyo");
  });

  it("defaults commentsEnabled to true when the field isn't submitted", async () => {
    const event = await insertEvent();

    await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "updateEvent",
          title: "New Title",
          description: "",
          startTime: "19:00",
          endTime: "21:00",
          location: "null",
        }),
      }),
    );

    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.commentsEnabled).toBe(true);
  });

  // isPublic and registrationOpen moved to the Publish tab's own setVisibility/
  // setEventRegistrationOpen actions (#296 follow-up) — updateEvent shouldn't
  // touch either one, even though a stale client could still submit them.
  it("leaves isPublic and registrationOpen untouched", async () => {
    const event = await insertEvent({
      isPublic: true,
      registrationOpen: false,
    });

    await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "updateEvent",
          title: "New Title",
          description: "",
          startTime: "19:00",
          endTime: "21:00",
          location: "null",
          isPublic: "false",
          registrationOpen: "true",
        }),
      }),
    );

    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.isPublic).toBe(true);
    expect(updated?.registrationOpen).toBe(false);
  });
});

// ── action: cancelEvent ───────────────────────────────────────────────────────

describe("edit action — banner", () => {
  const imageOf = async (eventId: number) =>
    (await getAttachmentUrls("event", [eventId], "banner")).get(
      String(eventId),
    ) ?? null;

  it("setBanner attaches the member's upload as the event's banner", async () => {
    await insertUser("u1", "u1@example.com");
    const event = await insertEvent();
    const blob = await insertBlob("u1");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "setBanner",
          blobId: String(blob.id),
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(await imageOf(event.id)).toContain(blob.key);
  });

  it("replacing the banner purges the old file; removeBanner purges and clears it", async () => {
    await insertUser("u1", "u1@example.com");
    const event = await insertEvent();
    const first = await insertBlob("u1");
    const second = await insertBlob("u1");
    const post = async (fields: Record<string, string>) =>
      action(
        await makeArgs({ eventId: event.id, request: makePostRequest(fields) }),
      );

    await post({ _action: "setBanner", blobId: String(first.id) });
    await post({ _action: "setBanner", blobId: String(second.id) });
    expect(fileStore.objects.has(first.key)).toBe(false);

    await post({ _action: "removeBanner" });
    expect(fileStore.objects.has(second.key)).toBe(false);
    expect(await imageOf(event.id)).toBeNull();
  });

  it("refuses someone else's upload", async () => {
    await insertUser("u1", "u1@example.com");
    await insertUser("u2", "u2@example.com");
    const event = await insertEvent();
    const theirs = await insertBlob("u2");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "setBanner",
          blobId: String(theirs.id),
        }),
      }),
    );

    expect(result).toEqual({ imageError: "That upload wasn't found" });
    expect(await imageOf(event.id)).toBeNull();
  });

  it("ignores an imageUrl submitted with the event details", async () => {
    const event = await insertEvent();

    await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "updateEvent",
          title: "New Title",
          description: "",
          startTime: "19:00",
          endTime: "21:00",
          location: "null",
          commentsEnabled: "true",
          imageUrl: "https://example.com/evil.jpg",
        }),
      }),
    );

    expect(await imageOf(event.id)).toBeNull();
  });
});

describe("edit action — cancelEvent", () => {
  it("sets the event's status to cancelled", async () => {
    const event = await insertEvent();

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({ _action: "cancelEvent" }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.status).toBe("cancelled");
  });

  it("cancels active registrations and refunds captured payments", async () => {
    const event = await insertEvent();
    await insertUser("attendee1", "attendee1@example.com");
    const [category] = await db
      .insert(eventCategories)
      .values({ name: "Open Mic", slug: "open-mic" })
      .returning({ id: eventCategories.id });
    const [tier] = await db
      .insert(registrationTiers)
      .values({
        categoryId: category.id,
        name: "Attendee",
        slug: "attendee",
      })
      .returning({ id: registrationTiers.id });
    const [reg] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        tierId: tier.id,
        userId: "attendee1",
        status: "confirmed",
      })
      .returning({ id: registrations.id });
    await db.insert(payments).values({
      registrationId: reg.id,
      stripePaymentIntentId: "pi_test_manage",
      amount: 1000,
      status: "succeeded",
    });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({ _action: "cancelEvent" }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updatedReg = await db.query.registrations.findFirst({
      where: eq(registrations.id, reg.id),
    });
    expect(updatedReg?.status).toBe("cancelled");
    expect(createRefund).toHaveBeenCalledWith({
      payment_intent: "pi_test_manage",
      amount: 1000,
    });
  });
});

// ── action: unknown _action ───────────────────────────────────────────────────

describe("edit action — unknown _action", () => {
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
