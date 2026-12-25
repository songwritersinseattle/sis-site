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
  getCalendarFeedToken,
  getOrCreateCalendarFeedToken,
  getUserIdForCalendarFeedToken,
  regenerateCalendarFeedToken,
} from "~/lib/events/calendarFeedToken.server";
import { user } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

async function insertUser(id = "u1") {
  await db
    .insert(user)
    .values({ id, name: "Alice", email: `${id}@example.com` });
  return id;
}

describe("getCalendarFeedToken", () => {
  it("returns null when the user has no token yet", async () => {
    const userId = await insertUser();
    expect(await getCalendarFeedToken(userId)).toBeNull();
  });
});

describe("getOrCreateCalendarFeedToken", () => {
  it("mints a token on first call and returns the same one afterward", async () => {
    const userId = await insertUser();
    const token = await getOrCreateCalendarFeedToken(userId);
    expect(token).toEqual(expect.any(String));
    expect(await getOrCreateCalendarFeedToken(userId)).toBe(token);
    expect(await getCalendarFeedToken(userId)).toBe(token);
  });

  it("gives different users different tokens", async () => {
    const userId = await insertUser("u1");
    const otherUserId = await insertUser("u2");
    const token = await getOrCreateCalendarFeedToken(userId);
    const otherToken = await getOrCreateCalendarFeedToken(otherUserId);
    expect(token).not.toBe(otherToken);
  });
});

describe("regenerateCalendarFeedToken", () => {
  it("replaces an existing token, invalidating it", async () => {
    const userId = await insertUser();
    const original = await getOrCreateCalendarFeedToken(userId);
    const regenerated = await regenerateCalendarFeedToken(userId);

    expect(regenerated).not.toBe(original);
    expect(await getCalendarFeedToken(userId)).toBe(regenerated);
    expect(await getUserIdForCalendarFeedToken(original)).toBeNull();
  });

  it("also works for a user with no prior token", async () => {
    const userId = await insertUser();
    const token = await regenerateCalendarFeedToken(userId);
    expect(await getCalendarFeedToken(userId)).toBe(token);
  });
});

describe("getUserIdForCalendarFeedToken", () => {
  it("resolves a token back to its owning user", async () => {
    const userId = await insertUser();
    const token = await getOrCreateCalendarFeedToken(userId);
    expect(await getUserIdForCalendarFeedToken(token)).toBe(userId);
  });

  it("returns null for an unknown token", async () => {
    expect(await getUserIdForCalendarFeedToken("nonexistent")).toBeNull();
  });
});
