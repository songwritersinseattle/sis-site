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
import { loader } from "~/routes/members/detail";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { setProfileLinks } from "~/lib/profileLinks.server";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  db,
  insertCredentialAccount,
  stubDbTransactions,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  Link: () => null,
}));

vi.mock("~/lib/db", async () => await import("~/test/db"));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
  abilityContext: { _key: "ability" },
}));

// ── imports that need mocks to be registered first ────────────────────────────

import { user as userTable } from "~/lib/db/schema";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeContext(userId: string | null, roles?: string[]): any {
  const store = new Map<unknown, unknown>([
    [userContext, userId ? { id: userId, roles } : null],
    [readDbContext, db],
  ]);
  return {
    get: (key: unknown) => store.get(key),
    set: (key: unknown, value: unknown) => {
      store.set(key, value);
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(opts: {
  currentUserId: string | null;
  targetUserId: string;
  roles?: string[];
}): any {
  return {
    context: makeContext(opts.currentUserId, opts.roles),
    params: { userId: opts.targetUserId },
  };
}

async function insertUser(
  id: string,
  name: string,
  profileVisibility?: "public" | "members" | "invisible",
) {
  await db
    .insert(userTable)
    .values({ id, name, email: `${id}@example.com`, profileVisibility });
  await insertCredentialAccount(id);
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("members/detail loader", () => {
  it("returns the profile and viewer id when visible", async () => {
    await insertUser("u2", "Bob", "public");

    const result = await loader(
      makeArgs({ currentUserId: "u1", targetUserId: "u2" }),
    );

    expect(result.profile.name).toBe("Bob");
    expect(result.viewerId).toBe("u1");
  });

  it("shows a public profile's links to a signed-out visitor", async () => {
    await insertUser("u2", "Bob", "public");
    const link = {
      url: "https://bob.bandcamp.com",
      label: null,
    };
    await setProfileLinks("u2", [link]);

    const result = await loader(
      makeArgs({ currentUserId: null, targetUserId: "u2" }),
    );

    expect(result.links).toEqual([link]);
  });

  it("throws 404 when the profile is members-only and the viewer is anonymous", async () => {
    await insertUser("u2", "Bob", "members");

    await expect(
      loader(makeArgs({ currentUserId: null, targetUserId: "u2" })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("throws 404 for a nonexistent user", async () => {
    await expect(
      loader(makeArgs({ currentUserId: "u1", targetUserId: "missing" })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("gives an admin the member's attendance history", async () => {
    await insertUser("admin", "Admin", "public");
    await insertUser("u2", "Bob", "public");

    const result = await loader(
      makeArgs({
        currentUserId: "admin",
        targetUserId: "u2",
        roles: ["superadmin"],
      }),
    );

    expect(result.attendanceHistory).toEqual({
      rsvps: 0,
      cancelled: 0,
      waitlisted: 0,
      attended: 0,
      noShows: 0,
      notComing: 0,
    });
  });

  it("withholds attendance history from other members and signed-out visitors", async () => {
    await insertUser("u1", "Ann", "public");
    await insertUser("u2", "Bob", "public");

    for (const currentUserId of ["u1", "u2", null]) {
      const result = await loader(
        makeArgs({ currentUserId, targetUserId: "u2" }),
      );
      expect(result.attendanceHistory).toBeNull();
    }
  });
});
