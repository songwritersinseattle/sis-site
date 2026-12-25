import {
  vi,
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  afterEach,
} from "vitest";
import { db, setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";
import { user } from "~/lib/db/schema";
import { auth } from "~/lib/auth.server";
import { getUserWithRoles } from "~/lib/auth-user.server";
import { loader } from "~/routes/api/current-user";

vi.mock("~/lib/auth.server", () => ({
  auth: { api: { getSession: vi.fn<typeof auth.api.getSession>() } },
}));

vi.mock("~/lib/auth-user.server", () => ({
  getUserWithRoles: vi.fn<typeof getUserWithRoles>(),
}));

const mockGetSession = vi.mocked(auth.api.getSession);
const mockGetUserWithRoles = vi.mocked(getUserWithRoles);

beforeEach(() => vi.clearAllMocks());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(): any {
  return { request: new Request("http://localhost/api/current-user") };
}

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

describe("api/current-user loader", () => {
  it("returns { user: null } when there is no session", async () => {
    mockGetSession.mockResolvedValue(null as never);

    const response = await loader(makeArgs());
    const json = await response.json();

    expect(json).toEqual({ user: null });
    expect(mockGetUserWithRoles).not.toHaveBeenCalled();
  });

  it("returns { user: null } when the session's user has no matching db row", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } } as never);
    mockGetUserWithRoles.mockResolvedValue(null);

    const response = await loader(makeArgs());
    const json = await response.json();

    expect(json).toEqual({ user: null });
  });

  it("narrows the response to only the wire-contract fields", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } } as never);
    mockGetUserWithRoles.mockResolvedValue({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      image: null,
      bio: null,
      stripeCustomerId: null,
      mailingListOptIn: false,
      profileVisibility: "members",
      accountSetupCompletedAt: new Date("2024-01-01"),
      emailVerified: true,
      role: null,
      banned: null,
      banReason: null,
      banExpires: null,
      createdAt: new Date("2024-01-01"),
      updatedAt: new Date("2024-01-01"),
      roles: ["superadmin"],
    });

    const response = await loader(makeArgs());
    const json = await response.json();

    expect(json).toEqual({
      user: {
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
        image: null,
        impersonatedBy: null,
        bio: null,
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
        accountSetupCompletedAt: "2024-01-01T00:00:00.000Z",
      },
    });
  });

  it("sends only the rules about their own things to a user whose roles grant none", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } } as never);
    mockGetUserWithRoles.mockResolvedValue({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      image: null,
      bio: null,
      accountSetupCompletedAt: new Date("2024-01-01"),
      roles: [],
    } as never);

    const response = await loader(makeArgs());
    const json = await response.json();

    expect(json.user.abilityRules).toEqual([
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
    ]);
  });

  describe("while an admin is viewing as the user (#654)", () => {
    const viewedAs = {
      id: "u2",
      name: "Member",
      email: "member@example.com",
      image: null,
      bio: null,
      accountSetupCompletedAt: new Date("2024-01-01"),
      roles: [],
    } as never;

    it("tells the client who is behind the session, by name", async () => {
      await db
        .insert(user)
        .values({ id: "admin1", name: "Ada Admin", email: "ada@example.com" });
      mockGetSession.mockResolvedValue({
        user: { id: "u2" },
        session: { impersonatedBy: "admin1" },
      } as never);
      mockGetUserWithRoles.mockResolvedValue(viewedAs);

      const json = await (await loader(makeArgs())).json();

      expect(json.user).toMatchObject({
        id: "u2",
        impersonatedBy: { id: "admin1", name: "Ada Admin" },
      });
    });

    it("gives the member's abilities, not the admin's", async () => {
      await db
        .insert(user)
        .values({ id: "admin1", name: "Ada Admin", email: "ada@example.com" });
      mockGetSession.mockResolvedValue({
        user: { id: "u2" },
        session: { impersonatedBy: "admin1" },
      } as never);
      mockGetUserWithRoles.mockResolvedValue(viewedAs);

      const json = await (await loader(makeArgs())).json();

      const subjects = json.user.abilityRules.flatMap(
        (r: { subject: string | string[] }) => r.subject,
      );
      expect(subjects).not.toContain("Admin");
      expect(subjects).not.toContain("Impersonation");
    });

    it("says nobody is behind an ordinary session", async () => {
      mockGetSession.mockResolvedValue({
        user: { id: "u2" },
        session: { impersonatedBy: null },
      } as never);
      mockGetUserWithRoles.mockResolvedValue(viewedAs);

      const json = await (await loader(makeArgs())).json();

      expect(json.user.impersonatedBy).toBeNull();
    });
  });
});
