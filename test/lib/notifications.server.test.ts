import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { eq } from "drizzle-orm";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { notificationOverrides, user } from "~/lib/db/schema";
import {
  getEnabledNotificationTypes,
  isNotificationEnabled,
  setEnabledNotificationTypes,
} from "~/lib/notifications.server";
import {
  ALL_NOTIFICATION_TYPES,
  NOTIFICATION_TYPES,
} from "~/lib/notifications";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUser(id: string) {
  await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
  return id;
}

// Most types default to enabled (opt-out), but newEvent defaults to
// disabled (opt-in, per #65) — so "everything at its default" isn't simply
// "everything enabled" the way it used to be.
const DEFAULT_ENABLED_TYPES = ALL_NOTIFICATION_TYPES.filter(
  (type) => NOTIFICATION_TYPES[type].defaultEnabled,
);

describe("isNotificationEnabled", () => {
  it("defaults to enabled when the user has no opt-out row", async () => {
    await insertUser("u1");
    expect(await isNotificationEnabled("u1", "hostRsvp")).toBe(true);
  });

  it("returns false once the user has opted out", async () => {
    await insertUser("u1");
    await setEnabledNotificationTypes("u1", []);
    expect(await isNotificationEnabled("u1", "hostRsvp")).toBe(false);
  });
});

describe("getEnabledNotificationTypes", () => {
  it("returns every type enabled by default", async () => {
    await insertUser("u1");
    expect(await getEnabledNotificationTypes("u1")).toEqual(
      DEFAULT_ENABLED_TYPES,
    );
  });

  it("excludes types the user has opted out of", async () => {
    await insertUser("u1");
    await setEnabledNotificationTypes("u1", []);
    expect(await getEnabledNotificationTypes("u1")).toEqual([]);
  });
});

describe("setEnabledNotificationTypes", () => {
  it("re-enables a previously disabled type", async () => {
    await insertUser("u1");
    await setEnabledNotificationTypes("u1", []);
    expect(await isNotificationEnabled("u1", "hostRsvp")).toBe(false);

    await setEnabledNotificationTypes("u1", ["hostRsvp"]);
    expect(await isNotificationEnabled("u1", "hostRsvp")).toBe(true);
  });

  it("only affects the given user's preferences", async () => {
    await insertUser("u1");
    await insertUser("u2");
    await setEnabledNotificationTypes("u1", []);

    expect(await isNotificationEnabled("u1", "hostRsvp")).toBe(false);
    expect(await isNotificationEnabled("u2", "hostRsvp")).toBe(true);
  });

  it("stores no row when the chosen value matches the type's default", async () => {
    await insertUser("u1");
    await setEnabledNotificationTypes("u1", DEFAULT_ENABLED_TYPES);

    const rows = await db.query.notificationOverrides.findMany({
      where: eq(notificationOverrides.userId, "u1"),
    });
    expect(rows).toEqual([]);
  });

  it("removes the override row once the value is set back to the default", async () => {
    await insertUser("u1");
    await setEnabledNotificationTypes("u1", []);
    expect(
      await db.query.notificationOverrides.findMany({
        where: eq(notificationOverrides.userId, "u1"),
      }),
    ).toHaveLength(DEFAULT_ENABLED_TYPES.length);

    await setEnabledNotificationTypes("u1", DEFAULT_ENABLED_TYPES);
    expect(
      await db.query.notificationOverrides.findMany({
        where: eq(notificationOverrides.userId, "u1"),
      }),
    ).toEqual([]);
  });
});
