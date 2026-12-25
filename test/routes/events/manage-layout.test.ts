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
import { loader } from "~/routes/events/manage-layout";
import { manageEventMiddleware } from "~/lib/events/manageEventMiddleware.server";
import { setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  Link: () => null,
  NavLink: () => null,
  Outlet: () => null,
}));

vi.mock("~/lib/auth-context", () => ({
  userContext: { _key: "user" },
  abilityContext: { _key: "ability" },
}));

vi.mock("~/lib/events/manageEventContext", () => ({
  manageEventContext: { _key: "manageEvent" },
}));

// ── imports after mocks ───────────────────────────────────────────────────────

import { userContext } from "~/lib/auth-context";
import { manageEventContext } from "~/lib/events/manageEventContext";
import { insertEvent, insertUser } from "./manage/testFixtures";
import { addEventHostByEmail } from "~/lib/events/hosts.server";

// ── test database lifecycle ───────────────────────────────────────────────────

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// ── helpers ───────────────────────────────────────────────────────────────────

/** Minimal RouterContextProvider-like Map, matching auth-middleware.test.ts's pattern. */
function makeContext(currentUser: { id: string; roles?: string[] } | null) {
  const store = new Map<unknown, unknown>([
    [
      userContext,
      currentUser ? { ...currentUser, roles: currentUser.roles ?? [] } : null,
    ],
    [manageEventContext, null],
  ]);
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    get: (key: unknown): any => store.get(key),
    set: (key: unknown, value: unknown) => {
      store.set(key, value);
    },
  };
}

const next = () => Promise.resolve(new Response());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeMiddlewareArgs(opts: {
  eventId: string | number;
  currentUser?: { id: string; roles?: string[] } | null;
  path?: string;
}): any {
  const path = opts.path ?? `/events/${opts.eventId}/manage`;
  return {
    params: { eventId: String(opts.eventId) },
    request: new Request(`http://localhost${path}`),
    url: new URL(`http://localhost${path}`),
    context: makeContext(opts.currentUser ?? null),
  };
}

// ── manageEventMiddleware ──────────────────────────────────────────────────────

describe("manageEventMiddleware", () => {
  it("throws 404 when eventId is not a valid number", async () => {
    await expect(
      manageEventMiddleware(
        makeMiddlewareArgs({ eventId: "not-a-number" }),
        next,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("redirects to login (with the originally-requested tab URL) when logged out", async () => {
    const event = await insertEvent();

    const result = await manageEventMiddleware(
      makeMiddlewareArgs({
        eventId: event.id,
        path: `/events/${event.id}/manage/registration`,
      }),
      next,
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(302);
    expect((result as Response).headers.get("Location")).toBe(
      `/login?redirect=${encodeURIComponent(`/events/${event.id}/manage/registration`)}`,
    );
  });

  it("throws 404 for a nonexistent event", async () => {
    await expect(
      manageEventMiddleware(
        makeMiddlewareArgs({
          eventId: 999999,
          currentUser: { id: "u1", roles: ["superadmin"] },
        }),
        next,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("throws 403 for a logged-in user who is neither host nor admin", async () => {
    const event = await insertEvent();
    await insertUser("u1", "user@example.com");

    await expect(
      manageEventMiddleware(
        makeMiddlewareArgs({ eventId: event.id, currentUser: { id: "u1" } }),
        next,
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("sets manageEventContext for a site admin, with canManageGrants true", async () => {
    const event = await insertEvent();
    const args = makeMiddlewareArgs({
      eventId: event.id,
      currentUser: { id: "admin1", roles: ["superadmin"] },
    });

    await manageEventMiddleware(args, next);

    const value = args.context.get(manageEventContext);
    expect(value.event.id).toBe(event.id);
    expect(value.canManageGrants).toBe(true);
  });

  it("sets manageEventContext for an event host, with canManageGrants false", async () => {
    const event = await insertEvent();
    await insertUser("u1", "host@example.com");
    await addEventHostByEmail(event.id, "host@example.com");
    const args = makeMiddlewareArgs({
      eventId: event.id,
      currentUser: { id: "u1" },
    });

    await manageEventMiddleware(args, next);

    const value = args.context.get(manageEventContext);
    expect(value.event.id).toBe(event.id);
    expect(value.canManageGrants).toBe(false);
  });
});

// ── loader ────────────────────────────────────────────────────────────────────

describe("manage-layout loader", () => {
  it("returns the event id, title and visibility from manageEventContext", () => {
    const store = new Map<unknown, unknown>([
      [
        manageEventContext,
        {
          event: { id: 42, isPublic: false },
          effective: { title: "Open Mic Night" },
          canManageGrants: true,
        },
      ],
    ]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const context = { get: (key: unknown): any => store.get(key) };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = loader({ context } as any);

    expect(result).toEqual({
      eventId: 42,
      title: "Open Mic Night",
      isPublic: false,
    });
  });

  it('defaults the title to "Event" when the effective title is null', () => {
    const store = new Map<unknown, unknown>([
      [
        manageEventContext,
        {
          event: { id: 42 },
          effective: { title: null },
          canManageGrants: true,
        },
      ],
    ]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const context = { get: (key: unknown): any => store.get(key) };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = loader({ context } as any);

    expect(result.title).toBe("Event");
  });
});
