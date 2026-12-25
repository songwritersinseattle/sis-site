import { vi, describe, it, expect, beforeEach } from "vitest";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { getProfileLinks } from "~/lib/profileLinks.server";
import { loader, action } from "~/routes/account-setup/index";

vi.mock("react-router", () => ({
  redirect: (url: string, init?: ResponseInit) =>
    new Response(null, {
      status: 302,
      headers: { Location: url, ...(init?.headers as Record<string, string>) },
    }),
  useFetcher: () => ({ submit: () => {}, Form: () => null, state: "idle" }),
  createContext: () => ({}),
}));

vi.mock("~/lib/db", async () => await import("~/test/db"));

vi.mock("~/components/Box", () => ({ Box: () => null }));

const enqueueListmonkSync = vi
  .fn<(...args: unknown[]) => Promise<void>>()
  .mockResolvedValue(undefined);
vi.mock("~/lib/listmonk.server", () => ({
  enqueueListmonkSync: (...args: Parameters<typeof enqueueListmonkSync>) =>
    enqueueListmonkSync(...args),
}));

// ── db setup ─────────────────────────────────────────────────────────────────

import { user as userTable } from "~/lib/db/authSchema";
import { notificationOverrides } from "~/lib/db/schema";
import {
  db,
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
} from "~/test/db";
import { beforeAll, afterAll, afterEach } from "vitest";

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// requireAuthMiddleware (tested in auth-middleware.test.ts) enforces "must
// be logged in" for this route in production. Here we just need a context
// carrying the authenticated user the middleware would have set.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(request: Request, userId = "u1"): any {
  const context = new Map();
  context.set(userContext, { id: userId, email: "alice@example.com" });
  context.set(readDbContext, db);
  return { request, params: {}, context };
}

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/account-setup", {
    method: "POST",
    body: formData,
  });
}

describe("account-setup loader", () => {
  it("returns the current user and their newEvent notification preference", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    const context = new Map();
    context.set(userContext, {
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    context.set(readDbContext, db);

    const result = await loader({
      request: new Request("http://localhost/account-setup"),
      params: {},
      context,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result.user.name).toBe("Alice");
    // newEvent defaults to off (see ~/lib/notifications.ts) and this user
    // has no override row yet.
    expect(result.newEventNotifications).toBe(false);
  });

  it("reflects an existing newEvent override", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    await db.insert(notificationOverrides).values({
      userId: "u1",
      notificationType: "newEvent",
      enabled: true,
    });
    const context = new Map();
    context.set(userContext, {
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    context.set(readDbContext, db);

    const result = await loader({
      request: new Request("http://localhost/account-setup"),
      params: {},
      context,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result.newEventNotifications).toBe(true);
  });
});

describe("account-setup action — completeSetup", () => {
  beforeEach(() => {
    enqueueListmonkSync.mockClear();
  });

  it("updates profile fields, opts into the mailing list and new-event emails, and marks setup complete", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });

    const result = await action(
      makeArgs(
        makePostRequest({
          _action: "completeSetup",
          name: "Alice Updated",
          bio: "Loves songwriting.",
          image: "https://example.com/alice.jpg",
          mailingListOptIn: "true",
          profileVisibility: "public",
          newEventNotifications: "true",
        }),
      ),
    );

    expect((result as Response).status).toBe(302);
    expect((result as Response).headers.get("Location")).toBe("/");

    const updated = await db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, "u1"),
    });
    expect(updated?.name).toBe("Alice Updated");
    expect(updated?.bio).toBe("Loves songwriting.");
    // A submitted URL is never trusted: photos come in through setPhoto.
    expect(updated?.image).toBeNull();
    expect(updated?.mailingListOptIn).toBe(true);
    expect(updated?.profileVisibility).toBe("public");
    expect(updated?.accountSetupCompletedAt).not.toBeNull();

    const override = await db.query.notificationOverrides.findFirst({
      where: (o, { eq }) => eq(o.userId, "u1"),
    });
    expect(override?.notificationType).toBe("newEvent");
    expect(override?.enabled).toBe(true);

    expect(enqueueListmonkSync).toHaveBeenCalledWith({
      email: "alice@example.com",
      name: "Alice Updated",
      mailingListOptIn: true,
    });
  });

  it("decodes an unchecked mailing-list checkbox as false", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });

    await action(
      makeArgs(
        makePostRequest({
          _action: "completeSetup",
          name: "Alice Updated",
          bio: "",
          mailingListOptIn: "false",
          profileVisibility: "members",
          newEventNotifications: "false",
        }),
      ),
    );

    const updated = await db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, "u1"),
    });
    expect(updated?.mailingListOptIn).toBe(false);

    // false === newEvent's defaultEnabled, so no override row is created.
    const override = await db.query.notificationOverrides.findFirst({
      where: (o, { eq }) => eq(o.userId, "u1"),
    });
    expect(override).toBeUndefined();
  });

  it("returns a form error and leaves setup incomplete when name is blank", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await action(
      makeArgs(
        makePostRequest({
          _action: "completeSetup",
          name: "",
          bio: "",
          mailingListOptIn: "false",
          newEventNotifications: "false",
        }),
      ),
    );

    expect(result).toHaveProperty("formState");

    const unchanged = await db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, "u1"),
    });
    expect(unchanged?.name).toBe("Alice");
    expect(unchanged?.accountSetupCompletedAt).toBeNull();
  });
});

describe("account-setup action — skip", () => {
  it("marks setup complete without touching profile fields", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });

    const result = await action(makeArgs(makePostRequest({ _action: "skip" })));

    expect((result as Response).status).toBe(302);
    expect((result as Response).headers.get("Location")).toBe("/");

    const updated = await db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, "u1"),
    });
    expect(updated?.name).toBe("Alice");
    expect(updated?.accountSetupCompletedAt).not.toBeNull();
  });
});

describe("account-setup action — profile links", () => {
  async function completeWith(links: { url: string; label: string }[]) {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });
    return action(
      makeArgs(
        makePostRequest({
          _action: "completeSetup",
          name: "Alice",
          bio: "",
          profileVisibility: "members",
          mailingListOptIn: "false",
          newEventNotifications: "false",
          links: JSON.stringify(links),
        }),
      ),
    );
  }

  const setupCompleted = async () =>
    (await db.query.user.findFirst())?.accountSetupCompletedAt != null;

  it("saves the links along with the rest of setup", async () => {
    await completeWith([{ url: "alice.bandcamp.com", label: "" }]);

    expect(await getProfileLinks("u1")).toEqual([
      { url: "https://alice.bandcamp.com", label: null },
    ]);
    expect(await setupCompleted()).toBe(true);
  });

  it("saves nothing and reports why when a link is invalid", async () => {
    const result = await completeWith([{ url: "nonsense", label: "" }]);

    expect(result).toHaveProperty("error", expect.stringMatching(/^Link 1: /));
    expect(await setupCompleted()).toBe(false);
  });
});
