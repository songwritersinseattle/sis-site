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
import { loader, action } from "~/routes/events/manage/publish";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

vi.mock("~/components/Button", () => ({ Button: () => null }));
vi.mock("~/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

vi.mock("~/lib/events/manageEventContext", () => ({
  manageEventContext: { _key: "manageEvent" },
}));

const enqueueEventAnnouncement = vi
  .fn<(eventId: number) => Promise<void>>()
  .mockResolvedValue(undefined);
vi.mock("~/lib/events/announceEvent.server", () => ({
  enqueueEventAnnouncement: (...args: [number]) =>
    enqueueEventAnnouncement(...args),
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { eq } from "drizzle-orm";
import { manageEventContext } from "~/lib/events/manageEventContext";
import { loadEvent } from "~/lib/events/loadEvent.server";
import { events } from "~/lib/db/schema";
import { insertEvent } from "./testFixtures";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => enqueueEventAnnouncement.mockClear());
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
  return new Request("http://localhost/events/1/manage/publish", {
    method: "POST",
    body: formData,
  });
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("publish loader", () => {
  it("returns the event's public/registrationOpen/status/announcedAt state", async () => {
    const event = await insertEvent({
      isPublic: true,
      registrationOpen: false,
    });

    const result = await loader(await makeArgs({ eventId: event.id }));

    expect(result).toEqual({
      isPublic: true,
      registrationOpen: false,
      status: "scheduled",
      announcedAt: null,
      canManageGrants: true,
      crossPostTitle: "Test Series",
      description: null,
      eventUrl: `http://localhost/events/${event.id}`,
    });
  });
});

// ── action: setVisibility ─────────────────────────────────────────────────────

describe("publish action — setVisibility", () => {
  it("publishes a hidden event", async () => {
    const event = await insertEvent({ isPublic: false });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "setVisibility",
          isPublic: "true",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.isPublic).toBe(true);
  });

  it("hides a public event", async () => {
    const event = await insertEvent({ isPublic: true });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "setVisibility",
          isPublic: "false",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.isPublic).toBe(false);
  });
});

// ── action: setEventRegistrationOpen ──────────────────────────────────────────

describe("publish action — setEventRegistrationOpen", () => {
  it("closes registration for the whole event", async () => {
    const event = await insertEvent({ registrationOpen: true });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "setEventRegistrationOpen",
          registrationOpen: "false",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.registrationOpen).toBe(false);
  });

  it("reopens registration for the whole event", async () => {
    const event = await insertEvent({ registrationOpen: false });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({
          _action: "setEventRegistrationOpen",
          registrationOpen: "true",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.registrationOpen).toBe(true);
  });
});

// ── action: announceEvent ─────────────────────────────────────────────────────

describe("publish action — announceEvent", () => {
  it("stamps newEventAnnouncedAt and enqueues the trigger message", async () => {
    const event = await insertEvent({ isPublic: true });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({ _action: "announceEvent" }),
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(enqueueEventAnnouncement).toHaveBeenCalledWith(event.id);
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.newEventAnnouncedAt).not.toBeNull();
  });

  it("refuses to re-announce an already-announced event", async () => {
    const event = await insertEvent({
      isPublic: true,
      newEventAnnouncedAt: new Date(),
    });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({ _action: "announceEvent" }),
      }),
    );

    expect(result).toEqual({ error: "This event has already been announced" });
    expect(enqueueEventAnnouncement).not.toHaveBeenCalled();
  });

  it("rolls back the claim and reports inline when enqueueing fails", async () => {
    const event = await insertEvent({ isPublic: true });
    enqueueEventAnnouncement.mockRejectedValueOnce(new Error("SQS is down"));

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({ _action: "announceEvent" }),
      }),
    );

    expect(result).toEqual({
      error: "Couldn't queue the announcement — please try again.",
    });
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.newEventAnnouncedAt).toBeNull();
  });

  it("refuses a non-public event", async () => {
    const event = await insertEvent({ isPublic: false });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({ _action: "announceEvent" }),
      }),
    );

    expect(result).toEqual({
      error: "Make this event public before announcing it",
    });
    expect(enqueueEventAnnouncement).not.toHaveBeenCalled();
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.newEventAnnouncedAt).toBeNull();
  });

  it("refuses a cancelled event", async () => {
    const event = await insertEvent({ isPublic: true, status: "cancelled" });

    const result = await action(
      await makeArgs({
        eventId: event.id,
        request: makePostRequest({ _action: "announceEvent" }),
      }),
    );

    expect(result).toEqual({
      error: "This event has been cancelled and can't be announced",
    });
    expect(enqueueEventAnnouncement).not.toHaveBeenCalled();
    const updated = await db.query.events.findFirst({
      where: eq(events.id, event.id),
    });
    expect(updated?.newEventAnnouncedAt).toBeNull();
  });
});

// ── action: unknown _action ───────────────────────────────────────────────────

describe("publish action — unknown _action", () => {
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
