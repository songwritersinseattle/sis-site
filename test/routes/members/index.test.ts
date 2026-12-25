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
import { readDbContext } from "~/lib/db-context";
import { loader } from "~/routes/members/index";
import { userContext } from "~/lib/auth-context";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  db,
  insertCredentialAccount,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  createContext: () => ({}),
  Link: () => null,
}));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
}));

// ── imports that need mocks to be registered first ────────────────────────────

import { user as userTable } from "~/lib/db/schema";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeContext(userId: string | null): any {
  const store = new Map<unknown, unknown>([
    [readDbContext, db],
    [userContext, userId ? { id: userId } : null],
  ]);
  return { get: (key: unknown) => store.get(key as never) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(opts: { currentUserId: string | null; url?: string }): any {
  return {
    context: makeContext(opts.currentUserId),
    request: new Request(opts.url ?? "http://localhost/members"),
  };
}

async function insertUser(
  id: string,
  name: string,
  profileVisibility?: "public" | "members" | "invisible",
  banned?: boolean,
) {
  await db.insert(userTable).values({
    id,
    name,
    email: `${id}@example.com`,
    profileVisibility,
    banned,
  });
  await insertCredentialAccount(id);
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("members/index loader", () => {
  it("lists public profiles to an anonymous viewer, excluding members-only and invisible ones", async () => {
    await insertUser("u1", "Alice", "public");
    await insertUser("u2", "Bob", "members");
    await insertUser("u3", "Carol", "invisible");

    const result = await loader(makeArgs({ currentUserId: null }));

    expect(result.members.map((m) => m.name)).toEqual(["Alice"]);
  });

  it("lists public and members-only profiles to a signed-in viewer, excluding invisible ones", async () => {
    await insertUser("u1", "Alice", "public");
    await insertUser("u2", "Bob", "members");
    await insertUser("u3", "Carol", "invisible");

    const result = await loader(makeArgs({ currentUserId: "u1" }));

    expect(result.members.map((m) => m.name)).toEqual(["Alice", "Bob"]);
  });

  it("excludes unclaimed placeholder accounts (no sign-in method yet)", async () => {
    await insertUser("u1", "Alice", "public");
    await db.insert(userTable).values({
      id: "ghost",
      name: "Guest Performer",
      email: "ghost@example.com",
      profileVisibility: "public",
    });

    const result = await loader(makeArgs({ currentUserId: null }));

    expect(result.members.map((m) => m.name)).toEqual(["Alice"]);
  });

  it("excludes deactivated (banned) members even when otherwise visible", async () => {
    await insertUser("u1", "Alice", "public");
    await insertUser("u2", "Bob", "public", true);

    const result = await loader(makeArgs({ currentUserId: "u1" }));

    expect(result.members.map((m) => m.name)).toEqual(["Alice"]);
  });

  it("orders members by name and paginates", async () => {
    for (let i = 0; i < 30; i++) {
      await insertUser(
        `u${i}`,
        `Member ${String(i).padStart(2, "0")}`,
        "public",
      );
    }

    const page1 = await loader(makeArgs({ currentUserId: null }));
    expect(page1.members).toHaveLength(24);
    expect(page1.members[0].name).toBe("Member 00");
    expect(page1.currentPage).toBe(1);
    expect(page1.totalPages).toBe(2);
    expect(page1.hasNext).toBe(true);
    expect(page1.hasPrev).toBe(false);

    const page2 = await loader(
      makeArgs({ currentUserId: null, url: "http://localhost/members?page=2" }),
    );
    expect(page2.members).toHaveLength(6);
    expect(page2.hasNext).toBe(false);
    expect(page2.hasPrev).toBe(true);
  });
});
