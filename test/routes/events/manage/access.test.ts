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
import { loader, action } from "~/routes/events/manage/access";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  createContext: () => ({}),
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

vi.mock("~/components/Box", () => ({ Box: () => null }));
vi.mock("~/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));
vi.mock("~/lib/form-contexts", () => ({ useAppForm: () => ({}) }));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
  abilityContext: { _key: "ability" },
}));

vi.mock("~/lib/events/manageEventContext", () => ({
  manageEventContext: { _key: "manageEvent" },
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { and, eq } from "drizzle-orm";
import { userContext } from "~/lib/auth-context";
import { manageEventContext } from "~/lib/events/manageEventContext";
import { loadEvent } from "~/lib/events/loadEvent.server";
import { capabilityGrants } from "~/lib/db/schema";
import { addEventHostByEmail, isEventHost } from "~/lib/events/hosts.server";
import { insertEvent, insertUser } from "./testFixtures";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function makeArgs(opts: {
  eventId: number;
  currentUser?: { id: string; roles?: string[] } | null;
  canManageGrants?: boolean;
  request?: Request;
}): Promise<any> {
  const loaded = (await loadEvent(opts.eventId))!;
  const store = new Map<unknown, unknown>([
    [readDbContext, db],
    [
      userContext,
      opts.currentUser
        ? { ...opts.currentUser, roles: opts.currentUser.roles ?? [] }
        : null,
    ],
    [
      manageEventContext,
      {
        ...loaded,
        canManageGrants:
          opts.canManageGrants ??
          (opts.currentUser?.roles ?? []).includes("superadmin"),
      },
    ],
  ]);
  return {
    params: { eventId: String(opts.eventId) },
    request: opts.request ?? new Request("http://localhost/"),
    context: {
      get: (key: unknown) => store.get(key),
      set: (key: unknown, value: unknown) => store.set(key, value),
    },
  };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/events/1/manage/access", {
    method: "POST",
    body: formData,
  });
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("access loader", () => {
  it("includes hosts for an event host with no admin roles", async () => {
    const event = await insertEvent();
    await insertUser("u1", "host@example.com");
    await addEventHostByEmail(event.id, "host@example.com");

    const result = await loader(
      await makeArgs({ eventId: event.id, currentUser: { id: "u1" } }),
    );

    expect(result.hosts).toEqual([
      {
        userId: "u1",
        name: "Test User",
        email: "host@example.com",
        image: null,
        bio: null,
      },
    ]);
    expect(result.canManageGrants).toBe(false);
  });

  it("sets canManageGrants: true for a site admin", async () => {
    const event = await insertEvent();

    const result = await loader(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
      }),
    );

    expect(result.canManageGrants).toBe(true);
  });
});

// ── action: addHost / removeHost ──────────────────────────────────────────────

describe("access action — addHost / removeHost", () => {
  it("addHost adds a host by email", async () => {
    const event = await insertEvent();
    await insertUser("u1", "newhost@example.com", "New Host");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "addHost",
          email: "newhost@example.com",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
  });

  it("addHost adds a host by userId", async () => {
    const event = await insertEvent();
    await insertUser("u1", "newhost@example.com", "New Host");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({ _action: "addHost", userId: "u1" }),
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(await isEventHost(event.id, "u1")).toBe(true);
  });

  it("addHost returns an error when no account has that email", async () => {
    const event = await insertEvent();

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "addHost",
          email: "nobody@example.com",
        }),
      }),
    );

    expect(result).toEqual({
      error: "No account found with email nobody@example.com",
    });
  });

  it("removeHost removes a host", async () => {
    const event = await insertEvent();
    await insertUser("u1", "host@example.com");
    await addEventHostByEmail(event.id, "host@example.com");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({ _action: "removeHost", userId: "u1" }),
      }),
    );

    expect(result).toEqual({ ok: true });
  });

  it("a host (non-admin) can manage hosts too", async () => {
    const event = await insertEvent();
    await insertUser("u1", "host@example.com");
    await addEventHostByEmail(event.id, "host@example.com");
    await insertUser("u2", "another@example.com");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "u1" },
        request: makePostRequest({
          _action: "addHost",
          email: "another@example.com",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
  });
});

// ── action: addGrant / removeGrant ────────────────────────────────────────────

describe("access action — addGrant / removeGrant", () => {
  it("throws 403 for a host without site-wide admin", async () => {
    const event = await insertEvent();
    await insertUser("host1", "host1@example.com");
    await addEventHostByEmail(event.id, "host1@example.com");
    await insertUser("u2", "reviewer@example.com");

    await expect(
      action(
        await makeArgs({
          eventId: event.id,
          currentUser: { id: "host1", roles: [] },
          request: makePostRequest({
            _action: "addGrant",
            email: "reviewer@example.com",
            capability: "review_applications",
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });

    const grants = await db
      .select()
      .from(capabilityGrants)
      .where(eq(capabilityGrants.scopeId, event.id));
    expect(grants).toHaveLength(0);
  });

  it("grants review_applications scoped to this event for a site admin", async () => {
    const event = await insertEvent();
    await insertUser("u2", "reviewer@example.com");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "addGrant",
          email: "reviewer@example.com",
          capability: "review_applications",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const grants = await db
      .select()
      .from(capabilityGrants)
      .where(
        and(
          eq(capabilityGrants.scopeType, "event"),
          eq(capabilityGrants.scopeId, event.id),
        ),
      );
    expect(grants).toMatchObject([
      { userId: "u2", capability: "review_applications" },
    ]);
  });

  it("grants both capabilities at once from a comma-separated capability field", async () => {
    const event = await insertEvent();
    await insertUser("u2", "both@example.com");

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "addGrant",
          email: "both@example.com",
          capability: "review_applications,manage_events",
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const grants = await db
      .select()
      .from(capabilityGrants)
      .where(
        and(
          eq(capabilityGrants.scopeType, "event"),
          eq(capabilityGrants.scopeId, event.id),
        ),
      );
    expect(grants.map((g) => g.capability).sort()).toEqual([
      "manage_events",
      "review_applications",
    ]);
  });

  it("throws 403 for a host attempting to remove a grant", async () => {
    const event = await insertEvent();
    await insertUser("host1", "host1@example.com");
    await addEventHostByEmail(event.id, "host1@example.com");
    await insertUser("u2", "reviewer@example.com");
    const [grant] = await db
      .insert(capabilityGrants)
      .values({
        userId: "u2",
        capability: "review_applications",
        scopeType: "event",
        scopeId: event.id,
      })
      .returning();

    await expect(
      action(
        await makeArgs({
          eventId: event.id,
          currentUser: { id: "host1", roles: [] },
          request: makePostRequest({
            _action: "removeGrant",
            grantId: String(grant.id),
          }),
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("removes a grant for a site admin", async () => {
    const event = await insertEvent();
    await insertUser("u2", "reviewer@example.com");
    const [grant] = await db
      .insert(capabilityGrants)
      .values({
        userId: "u2",
        capability: "review_applications",
        scopeType: "event",
        scopeId: event.id,
      })
      .returning();

    const result = await action(
      await makeArgs({
        eventId: event.id,
        currentUser: { id: "admin1", roles: ["superadmin"] },
        request: makePostRequest({
          _action: "removeGrant",
          grantId: String(grant.id),
        }),
      }),
    );

    expect(result).toEqual({ ok: true });
    const grants = await db
      .select()
      .from(capabilityGrants)
      .where(eq(capabilityGrants.id, grant.id));
    expect(grants).toHaveLength(0);
  });
});

// ── action: unknown _action ───────────────────────────────────────────────────

describe("access action — unknown _action", () => {
  it("throws a 400 response", async () => {
    const event = await insertEvent();

    await expect(
      action(
        await makeArgs({
          eventId: event.id,
          currentUser: { id: "admin1", roles: ["superadmin"] },
          request: makePostRequest({ _action: "bogus" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
