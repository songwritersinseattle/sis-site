import { vi, describe, it, expect } from "vitest";
import { userContext } from "~/lib/auth-context";
import { loader, action } from "~/routes/my-account/profile";

vi.mock("react-router", () => ({
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  useActionData: () => undefined,
  Link: () => null,
  // auth-context.ts calls this at module load time to mint userContext /
  // sessionContext keys — a plain object is all a test needs it to be.
  createContext: () => ({}),
}));

vi.mock("~/components/Box", () => ({ Box: () => null }));
vi.mock("~/components/Forms", () => ({
  Form: () => null,
  TextField: () => null,
}));

const enqueueListmonkSync = vi
  .fn<(...args: unknown[]) => Promise<void>>()
  .mockResolvedValue(undefined);
vi.mock("~/lib/listmonk.server", () => ({
  enqueueListmonkSync: (...args: Parameters<typeof enqueueListmonkSync>) =>
    enqueueListmonkSync(...args),
}));

// ── db setup ─────────────────────────────────────────────────────────────────

import { user as userTable } from "~/lib/db/authSchema";
import { db, setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";
import { beforeAll, afterAll, beforeEach, afterEach } from "vitest";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

// requireAuthMiddleware (tested in auth-middleware.test.ts) is what actually
// enforces "must be logged in" for this route in production — it runs on
// the parent layout before the loader/action below ever get a chance to.
// Here we just need a context carrying the authenticated user the
// middleware would have set.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(
  request = new Request("http://localhost/my-account"),
  userId = "u1",
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const context = new Map();
  context.set(userContext, { id: userId });
  return { request, params: {}, context };
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("my-account/profile loader", () => {
  it("reports every notification type enabled by default", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await loader(makeArgs());

    expect(result).toMatchObject({
      enabledNotificationTypes: [
        "hostRsvp",
        "hostCancellation",
        "hostWaitlistPromotion",
        "hostApplicationSubmitted",
        "hostApplicationDecided",
        "hostApplicationWithdrawn",
        "hostComment",
        "eventComment",
        "commentReply",
        "newMessage",
        "classifiedAdExpiring",
        "commentReported",
        "messageReported",
        "classifiedAdReported",
      ],
    });
  });

  it("hides the admin-only commentReported type from a non-admin", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await loader(makeArgs());

    expect(result.visibleNotificationTypes).not.toContain("commentReported");
    expect(result.visibleNotificationTypes).not.toContain(
      "classifiedAdReported",
    );
  });

  it("shows commentReported to a superadmin", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });
    const context = new Map();
    context.set(userContext, { id: "u1", roles: ["superadmin"] });

    const result = await loader({
      request: new Request("http://localhost/my-account"),
      params: {},
      context,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result.visibleNotificationTypes).toContain("commentReported");
    expect(result.visibleNotificationTypes).toContain("classifiedAdReported");
  });
});

// ── action ────────────────────────────────────────────────────────────────────

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/my-account", {
    method: "POST",
    body: formData,
  });
}

describe("my-account/profile action — updateProfile", () => {
  beforeEach(() => {
    enqueueListmonkSync.mockClear();
  });

  it("syncs the member to Listmonk with their current opt-in status", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      mailingListOptIn: true,
    });

    // The real requireAuthMiddleware populates userContext with the full
    // AuthUser row (see auth-middleware.ts) — makeArgs's default stub only
    // carries `id`, so build a fuller context here to exercise the fields
    // the sync call reads off currentUser.
    const context = new Map();
    context.set(userContext, {
      id: "u1",
      email: "alice@example.com",
      mailingListOptIn: true,
    });

    await action({
      request: makePostRequest({
        _action: "updateProfile",
        name: "Alice Updated",
        bio: "",
        profileVisibility: "members",
      }),
      params: {},
      context,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(enqueueListmonkSync).toHaveBeenCalledWith({
      email: "alice@example.com",
      name: "Alice Updated",
      mailingListOptIn: true,
    });
  });

  it("updates the user's name and bio, ignoring a submitted image URL", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await action(
      makeArgs(
        makePostRequest({
          _action: "updateProfile",
          name: "Alice Updated",
          bio: "Loves songwriting.",
          image: "https://example.com/alice.jpg",
          profileVisibility: "public",
        }),
      ),
    );

    expect(result).toEqual({ ok: true });

    const updated = await db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, "u1"),
    });
    expect(updated?.name).toBe("Alice Updated");
    expect(updated?.bio).toBe("Loves songwriting.");
    expect(updated?.image).toBeNull();
    expect(updated?.profileVisibility).toBe("public");
  });

  it("returns a form error when name is blank", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await action(
      makeArgs(
        makePostRequest({
          _action: "updateProfile",
          name: "",
          bio: "",
        }),
      ),
    );

    expect(result).toHaveProperty("profileFormState");

    const unchanged = await db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, "u1"),
    });
    expect(unchanged?.name).toBe("Alice");
  });
});

describe("my-account/profile action — updateMailingListPreference", () => {
  beforeEach(() => {
    enqueueListmonkSync.mockClear();
  });

  it("opts a user in and syncs the change to Listmonk", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      mailingListOptIn: false,
    });
    const context = new Map();
    context.set(userContext, {
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });

    const result = await action({
      request: makePostRequest({
        _action: "updateMailingListPreference",
        mailingListOptIn: "true",
      }),
      params: {},
      context,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    expect(result).toEqual({ ok: true });

    const updated = await db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, "u1"),
    });
    expect(updated?.mailingListOptIn).toBe(true);

    expect(enqueueListmonkSync).toHaveBeenCalledWith({
      email: "alice@example.com",
      name: "Alice",
      mailingListOptIn: true,
    });
  });

  it("opts a user out, independent of any prior opt-in", async () => {
    await db.insert(userTable).values({
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
      mailingListOptIn: true,
    });
    const context = new Map();
    context.set(userContext, {
      id: "u1",
      name: "Alice",
      email: "alice@example.com",
    });

    await action({
      request: makePostRequest({
        _action: "updateMailingListPreference",
        mailingListOptIn: "false",
      }),
      params: {},
      context,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const updated = await db.query.user.findFirst({
      where: (u, { eq }) => eq(u.id, "u1"),
    });
    expect(updated?.mailingListOptIn).toBe(false);
  });
});

describe("my-account/profile action — updateNotificationPreferences", () => {
  it("disables a notification type when it's omitted from the submission", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const formData = new FormData();
    formData.set("_action", "updateNotificationPreferences");
    const result = await action(
      makeArgs(
        new Request("http://localhost/my-account", {
          method: "POST",
          body: formData,
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await loader(makeArgs());
    expect(updated).toMatchObject({ enabledNotificationTypes: [] });
  });

  it("re-enables a notification type included in the submission", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const disableFormData = new FormData();
    disableFormData.set("_action", "updateNotificationPreferences");
    await action(
      makeArgs(
        new Request("http://localhost/my-account", {
          method: "POST",
          body: disableFormData,
        }),
      ),
    );

    const enableFormData = new FormData();
    enableFormData.set("_action", "updateNotificationPreferences");
    enableFormData.append("enabledTypes", "hostRsvp");
    const result = await action(
      makeArgs(
        new Request("http://localhost/my-account", {
          method: "POST",
          body: enableFormData,
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await loader(makeArgs());
    expect(updated).toMatchObject({
      enabledNotificationTypes: ["hostRsvp"],
    });
  });

  it("ignores unknown notification type values", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const formData = new FormData();
    formData.set("_action", "updateNotificationPreferences");
    formData.append("enabledTypes", "bogusType");
    const result = await action(
      makeArgs(
        new Request("http://localhost/my-account", {
          method: "POST",
          body: formData,
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await loader(makeArgs());
    expect(updated).toMatchObject({ enabledNotificationTypes: [] });
  });

  it("enables the opt-in newEvent type when included in the submission", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const formData = new FormData();
    formData.set("_action", "updateNotificationPreferences");
    formData.append("enabledTypes", "newEvent");
    const result = await action(
      makeArgs(
        new Request("http://localhost/my-account", {
          method: "POST",
          body: formData,
        }),
      ),
    );

    expect(result).toEqual({ ok: true });
    const updated = await loader(makeArgs());
    expect(updated).toMatchObject({ enabledNotificationTypes: ["newEvent"] });
  });
});
