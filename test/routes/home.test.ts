import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { loader, shouldRevalidate } from "~/routes/home";
import { userContext } from "~/lib/auth-context";
import type { AuthUser } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { banners, pages } from "~/lib/db/schema";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
// The home route renders the page whose slug is "index" from the database.
beforeEach(async () => {
  await db
    .insert(pages)
    .values({ slug: "index", title: "Home", body: "Welcome **friends**." });
});
afterEach(rollbackDb);

function makeLoaderArgs(user: AuthUser | null) {
  const context = new Map();
  context.set(userContext, user);
  context.set(readDbContext, db);
  return {
    request: new Request("http://localhost/"),
    params: {},
    context,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

const mockAuthUser: AuthUser = {
  id: "u1",
  name: "Test User",
  email: "test@example.com",
  emailVerified: true,
  image: null,
  bio: null,
  stripeCustomerId: "cus_secret123",
  mailingListOptIn: false,
  profileVisibility: "members",
  accountSetupCompletedAt: new Date("2024-01-01"),
  role: null,
  banned: true,
  banReason: "test ban reason",
  banExpires: null,
  createdAt: new Date("2023-01-01"),
  updatedAt: new Date("2023-06-01"),
  roles: ["superadmin"],
};

describe("home loader", () => {
  it("returns currentUser: null when there's no session (#260)", async () => {
    const result = await loader(makeLoaderArgs(null));

    expect(result.currentUser).toBeNull();
  });

  it("narrows currentUser to the public contract, dropping sensitive fields (#260)", async () => {
    const result = await loader(makeLoaderArgs(mockAuthUser));

    expect(result.currentUser).toEqual({
      id: "u1",
      name: "Test User",
      email: "test@example.com",
      image: null,
      bio: null,
      accountSetupCompletedAt: mockAuthUser.accountSetupCompletedAt,
      roles: ["superadmin"],
      abilityRules: [
        { action: "access", subject: "Admin" },
        { action: "update", subject: "ClassifiedAd" },
        {
          action: "manage",
          subject: [
            "Page",
            "Post",
            "Term",
            "NavigationItem",
            "Comment",
            "User",
            "EventCategory",
            "ClassifiedCategory",
            "Coupon",
          ],
        },
        { action: "create", subject: "Impersonation" },
        {
          action: "create",
          subject: "Impersonation",
          conditions: { targetUserId: "u1" },
          inverted: true,
        },
        {
          action: "create",
          subject: "Impersonation",
          conditions: { targetRoles: "superadmin" },
          inverted: true,
        },
        { action: "manage", subject: ["EventSeries", "Event"] },
        { action: "review", subject: "RegistrationRequest" },
        { action: "read", subject: ["OnlineDetails", "AttendanceHistory"] },
        { action: "delete", subject: "Registration" },
        { action: "manage", subject: "Banner" },
        {
          action: ["update", "delete"],
          subject: "Registration",
          conditions: { userId: "u1" },
        },
        {
          action: ["update", "delete"],
          subject: "RegistrationRequest",
          conditions: { userId: "u1" },
        },
        { action: "read", subject: "Payment", conditions: { userId: "u1" } },
        {
          action: "manage",
          subject: "ClassifiedAd",
          conditions: { posterId: "u1" },
        },
        { action: "read", subject: "User", conditions: { id: "u1" } },
        {
          action: ["read", "update"],
          subject: "Conversation",
          conditions: { participantUserIds: "u1" },
        },
      ],
    });
    expect(result.currentUser).not.toHaveProperty("stripeCustomerId");
    expect(result.currentUser).not.toHaveProperty("banReason");
    expect(result.currentUser).not.toHaveProperty("emailVerified");
    expect(result.currentUser).not.toHaveProperty("createdAt");
    expect(result.currentUser).not.toHaveProperty("updatedAt");
  });

  it("loads the events calendar, for the month asked for", async () => {
    const args = makeLoaderArgs(null);
    args.request = new Request("http://localhost/?month=2020-12");

    const result = await loader(args);

    expect(result.calendar.month).toBe("2020-12");
    expect(result.eventFilters).toMatchObject({
      isLoggedIn: false,
      calendarFeedUrl: null,
    });
  });

  it("renders the page called index from the database", async () => {
    const result = await loader(makeLoaderArgs(null));

    expect(result.page.title).toBe("Home");
    expect(result.page.html).toContain("<strong>friends</strong>");
  });

  it("is not found when there is no published index page", async () => {
    await db.update(pages).set({ published: false });

    await expect(loader(makeLoaderArgs(null))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("returns the home page banners visible to the viewer", async () => {
    await db.delete(banners);
    await db.insert(banners).values([
      { body: "members only", audience: "members", sortOrder: 0 },
      { body: "everyone", audience: "everyone", sortOrder: 1 },
    ]);

    const anonymous = await loader(makeLoaderArgs(null));
    expect(anonymous.banners.map((b) => b.body)).toEqual(["everyone"]);

    const member = await loader(makeLoaderArgs(mockAuthUser));
    expect(member.banners.map((b) => b.body)).toEqual([
      "members only",
      "everyone",
    ]);
  });
});

describe("home shouldRevalidate", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const args = (formAction: string, defaultShouldRevalidate: boolean) =>
    ({ formAction, defaultShouldRevalidate }) as any;

  it("refreshes after a banner dismissal even when the default says not to", () => {
    // The default is false after a 4xx action response, e.g. a 409 for a
    // banner that was already dismissed in another tab.
    expect(shouldRevalidate(args("/api/banners/3/dismiss", false))).toBe(true);
  });

  it("leaves every other submission on the default", () => {
    expect(shouldRevalidate(args("/logout", false))).toBe(false);
    expect(shouldRevalidate(args("/logout", true))).toBe(true);
  });
});
