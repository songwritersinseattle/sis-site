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
import {
  addEventHost,
  addEventHostByEmail,
  addEventHostByUserId,
  addSeriesHost,
  addSeriesHostByEmail,
  addSeriesHostByUserId,
  copySeriesHostsToEvent,
  getEventHosts,
  getNotifiableEventHosts,
  getSeriesHosts,
  isAnyHost,
  isEventHost,
  isSeriesHost,
  removeEventHost,
  removeSeriesHost,
} from "~/lib/events/hosts.server";
import { eventSeries, events, user } from "~/lib/db/schema";
import { setEnabledNotificationTypes } from "~/lib/notifications.server";
import { eventTimes } from "~/test/events";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertSeries() {
  const [series] = await db
    .insert(eventSeries)
    .values({ name: "Test Series", startTime: "19:00:00", endTime: "21:00:00" })
    .returning({ id: eventSeries.id });
  return series.id;
}

async function insertEvent(seriesId?: number) {
  const resolvedSeriesId = seriesId ?? (await insertSeries());
  const [event] = await db
    .insert(events)
    .values({
      seriesId: resolvedSeriesId,
      originalDate: "2026-06-13",
      ...eventTimes({
        date: "2026-06-13",
        startTime: "19:00:00",
        endTime: "21:00:00",
      }),
    })
    .returning({ id: events.id });
  return event.id;
}

async function insertUser(id: string, email: string, name = "Test User") {
  await db.insert(user).values({ id, email, name });
  return id;
}

describe("getEventHosts / isEventHost", () => {
  it("returns hosts joined with user details", async () => {
    const eventId = await insertEvent();
    await insertUser("u1", "host@example.com", "Hosty McHostface");

    expect(await isEventHost(eventId, "u1")).toBe(false);
    await addEventHostByEmail(eventId, "host@example.com");
    expect(await isEventHost(eventId, "u1")).toBe(true);

    const hosts = await getEventHosts(eventId);
    expect(hosts).toEqual([
      {
        userId: "u1",
        name: "Hosty McHostface",
        email: "host@example.com",
        image: null,
        bio: null,
      },
    ]);
  });

  it("returns an empty list for an event with no hosts", async () => {
    const eventId = await insertEvent();
    expect(await getEventHosts(eventId)).toEqual([]);
  });
});

describe("getNotifiableEventHosts", () => {
  it("excludes hosts who've turned off the given notification type", async () => {
    const eventId = await insertEvent();
    await insertUser("u1", "host1@example.com", "Host One");
    await insertUser("u2", "host2@example.com", "Host Two");
    await addEventHostByEmail(eventId, "host1@example.com");
    await addEventHostByEmail(eventId, "host2@example.com");
    await setEnabledNotificationTypes("u2", [
      "hostCancellation",
      "hostWaitlistPromotion",
    ]);

    const hosts = await getNotifiableEventHosts(eventId, "hostRsvp");
    expect(hosts).toEqual([
      expect.objectContaining({ userId: "u1", email: "host1@example.com" }),
    ]);
  });

  it("returns an empty list for an event with no hosts", async () => {
    const eventId = await insertEvent();
    expect(await getNotifiableEventHosts(eventId, "hostRsvp")).toEqual([]);
  });
});

describe("addEventHostByEmail", () => {
  it("errors when no user has that email", async () => {
    const eventId = await insertEvent();
    const result = await addEventHostByEmail(eventId, "nobody@example.com");
    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });

  it("throws when the user is already a host (fails loud, no silent no-op)", async () => {
    const eventId = await insertEvent();
    await insertUser("u1", "host@example.com");
    await addEventHostByEmail(eventId, "host@example.com");

    await expect(
      addEventHostByEmail(eventId, "host@example.com"),
    ).rejects.toThrow(/event_hosts/);
  });
});

describe("removeEventHost", () => {
  it("removes the host", async () => {
    const eventId = await insertEvent();
    await insertUser("u1", "host@example.com");
    await addEventHostByEmail(eventId, "host@example.com");

    await removeEventHost(eventId, "u1");

    expect(await isEventHost(eventId, "u1")).toBe(false);
  });
});

describe("getSeriesHosts / isSeriesHost", () => {
  it("returns series hosts joined with user details", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host@example.com", "Series Hosty");

    expect(await isSeriesHost(seriesId, "u1")).toBe(false);
    await addSeriesHostByEmail(seriesId, "host@example.com");
    expect(await isSeriesHost(seriesId, "u1")).toBe(true);

    expect(await getSeriesHosts(seriesId)).toEqual([
      {
        userId: "u1",
        name: "Series Hosty",
        email: "host@example.com",
        image: null,
        bio: null,
      },
    ]);
  });
});

describe("addSeriesHostByEmail", () => {
  it("errors when no user has that email", async () => {
    const seriesId = await insertSeries();
    const result = await addSeriesHostByEmail(seriesId, "nobody@example.com");
    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });

  it("throws when the user is already a series host (fails loud)", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host@example.com");
    await addSeriesHostByEmail(seriesId, "host@example.com");

    await expect(
      addSeriesHostByEmail(seriesId, "host@example.com"),
    ).rejects.toThrow(/event_series_hosts/);
  });
});

describe("removeSeriesHost", () => {
  it("removes the series host", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host@example.com");
    await addSeriesHostByEmail(seriesId, "host@example.com");

    await removeSeriesHost(seriesId, "u1");

    expect(await isSeriesHost(seriesId, "u1")).toBe(false);
  });
});

describe("copySeriesHostsToEvent", () => {
  it("copies every current series host onto the event as a per-event host", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host1@example.com", "Host One");
    await insertUser("u2", "host2@example.com", "Host Two");
    await addSeriesHostByEmail(seriesId, "host1@example.com");
    await addSeriesHostByEmail(seriesId, "host2@example.com");

    const eventId = await insertEvent(seriesId);
    await copySeriesHostsToEvent(seriesId, eventId);

    const hosts = await getEventHosts(eventId);
    expect(hosts.map((h) => h.userId).sort()).toEqual(["u1", "u2"]);
  });

  it("does nothing when the series has no hosts", async () => {
    const seriesId = await insertSeries();
    const eventId = await insertEvent(seriesId);

    await copySeriesHostsToEvent(seriesId, eventId);

    expect(await getEventHosts(eventId)).toEqual([]);
  });

  it("is safe to call again without throwing on already-copied hosts", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host@example.com");
    await addSeriesHostByEmail(seriesId, "host@example.com");
    const eventId = await insertEvent(seriesId);

    await copySeriesHostsToEvent(seriesId, eventId);
    await expect(
      copySeriesHostsToEvent(seriesId, eventId),
    ).resolves.toBeUndefined();

    expect(await getEventHosts(eventId)).toHaveLength(1);
  });
});

describe("isAnyHost", () => {
  it("returns false for a user who hosts nothing", async () => {
    await insertUser("u1", "rando@example.com");
    expect(await isAnyHost("u1")).toBe(false);
  });

  it("returns true for an event host", async () => {
    const eventId = await insertEvent();
    await insertUser("u1", "host@example.com");
    await addEventHostByEmail(eventId, "host@example.com");

    expect(await isAnyHost("u1")).toBe(true);
  });

  it("returns true for a series host with no per-event host row", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host@example.com");
    await addSeriesHostByEmail(seriesId, "host@example.com");

    expect(await isAnyHost("u1")).toBe(true);
  });
});

describe("addEventHostByUserId / addEventHost", () => {
  it("addEventHostByUserId adds the given userId as a host", async () => {
    const eventId = await insertEvent();
    await insertUser("u1", "host@example.com");

    const result = await addEventHostByUserId(eventId, "u1");

    expect(result).toEqual({ ok: true });
    expect(await isEventHost(eventId, "u1")).toBe(true);
  });

  it("addEventHostByUserId throws when the userId doesn't reference a real user", async () => {
    const eventId = await insertEvent();

    await expect(
      addEventHostByUserId(eventId, "nonexistent-user-id"),
    ).rejects.toThrow(/event_hosts/);
  });

  it("addEventHost dispatches to addEventHostByUserId when given a userId", async () => {
    const eventId = await insertEvent();
    await insertUser("u1", "host@example.com");

    const result = await addEventHost(eventId, { userId: "u1" });

    expect(result).toEqual({ ok: true });
    expect(await isEventHost(eventId, "u1")).toBe(true);
  });

  it("addEventHost dispatches to addEventHostByEmail when given an email", async () => {
    const eventId = await insertEvent();
    await insertUser("u1", "host@example.com");

    const result = await addEventHost(eventId, { email: "host@example.com" });

    expect(result).toEqual({ ok: true });
    expect(await isEventHost(eventId, "u1")).toBe(true);
  });

  it("addEventHost returns an error for an email with no matching account", async () => {
    const eventId = await insertEvent();

    const result = await addEventHost(eventId, {
      email: "nobody@example.com",
    });

    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });
});

describe("addSeriesHostByUserId / addSeriesHost", () => {
  it("addSeriesHostByUserId adds the given userId as a host", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host@example.com");

    const result = await addSeriesHostByUserId(seriesId, "u1");

    expect(result).toEqual({ ok: true });
    expect(await isSeriesHost(seriesId, "u1")).toBe(true);
  });

  it("addSeriesHostByUserId throws when the userId doesn't reference a real user", async () => {
    const seriesId = await insertSeries();

    await expect(
      addSeriesHostByUserId(seriesId, "nonexistent-user-id"),
    ).rejects.toThrow(/event_series_hosts/);
  });

  it("addSeriesHost dispatches to addSeriesHostByUserId when given a userId", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host@example.com");

    const result = await addSeriesHost(seriesId, { userId: "u1" });

    expect(result).toEqual({ ok: true });
    expect(await isSeriesHost(seriesId, "u1")).toBe(true);
  });

  it("addSeriesHost dispatches to addSeriesHostByEmail when given an email", async () => {
    const seriesId = await insertSeries();
    await insertUser("u1", "host@example.com");

    const result = await addSeriesHost(seriesId, {
      email: "host@example.com",
    });

    expect(result).toEqual({ ok: true });
    expect(await isSeriesHost(seriesId, "u1")).toBe(true);
  });

  it("addSeriesHost returns an error for an email with no matching account", async () => {
    const seriesId = await insertSeries();

    const result = await addSeriesHost(seriesId, {
      email: "nobody@example.com",
    });

    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });
});
