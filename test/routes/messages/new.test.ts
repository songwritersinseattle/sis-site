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
import { loader, action } from "~/routes/messages/new";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import {
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
  db,
  insertCredentialAccount,
} from "~/test/db";

// ── module mocks ──────────────────────────────────────────────────────────────

vi.mock("react-router", () => ({
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  Link: () => null,
  createContext: (defaultValue?: unknown) => ({ defaultValue }),
  useFetcher: () => ({ Form: () => null, state: "idle", data: undefined }),
}));

// ── imports that need mocks to be registered first ────────────────────────────

import {
  user as userTable,
  conversations,
  messages,
  classifiedAds,
  classifiedCategories,
} from "~/lib/db/schema";
import { startConversationWithMessage } from "~/lib/messages.server";
import { eq } from "drizzle-orm";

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
function makeArgs(opts: {
  viewerId: string;
  targetUserId: string;
  request?: Request;
}): any {
  const store = new Map<unknown, unknown>([
    [userContext, { id: opts.viewerId }],
    [readDbContext, db],
  ]);
  return {
    context: {
      get: (key: unknown) => store.get(key as never),
      set: (key: unknown, value: unknown) => {
        store.set(key as never, value as never);
      },
    },
    params: { userId: opts.targetUserId },
    request: opts.request ?? new Request("http://localhost/messages/new/u2"),
  };
}

function makePostRequest(
  fields: Record<string, string>,
  url = "http://localhost/messages/new/u2",
): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return new Request(url, {
    method: "POST",
    body: formData,
  });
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

describe("messages/new loader", () => {
  it("returns the recipient when there's no existing conversation", async () => {
    await insertUser("u1", "Alice");
    await insertUser("u2", "Bob", "public");

    const result = await loader(
      makeArgs({ viewerId: "u1", targetUserId: "u2" }),
    );

    expect(result).toMatchObject({ recipient: { name: "Bob" } });
  });

  it("redirects to the real thread when a conversation already exists", async () => {
    await insertUser("u1", "Alice");
    await insertUser("u2", "Bob", "public");
    const started = await startConversationWithMessage("u1", "u2", "Hi");
    if ("error" in started) throw new Error(started.error);

    const result = (await loader(
      makeArgs({ viewerId: "u1", targetUserId: "u2" }),
    )) as Response;

    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe(
      `/messages/${started.conversationId}`,
    );
  });

  describe("responding to a classified ad (?ad=)", () => {
    async function insertAd(
      posterId: string,
      overrides: Partial<{
        title: string;
        status: "open" | "fulfilled" | "expired";
      }> = {},
    ) {
      const [category] = await db
        .insert(classifiedCategories)
        .values({ name: `Gear ${posterId}` })
        .returning({ id: classifiedCategories.id });
      const [ad] = await db
        .insert(classifiedAds)
        .values({
          posterId,
          categoryId: category.id,
          title: "Wanted: bass",
          description: "Text",
          ...overrides,
        })
        .returning({ id: classifiedAds.id });
      return ad.id;
    }

    const adRequest = (adId: number | string) =>
      new Request(`http://localhost/messages/new/u2?ad=${adId}`);

    it("returns the recipient with the ad it's about", async () => {
      await insertUser("u1", "Alice");
      await insertUser("u2", "Bob", "public");
      const adId = await insertAd("u2");

      const result = await loader(
        makeArgs({
          viewerId: "u1",
          targetUserId: "u2",
          request: adRequest(adId),
        }),
      );

      expect(result).toMatchObject({
        recipient: { name: "Bob" },
        classifiedAd: {
          id: adId,
          title: "Wanted: bass",
          description: "Text",
          status: "open",
        },
      });
    });

    it("reaches a poster whose profile is invisible, only through their ad", async () => {
      await insertUser("u1", "Alice");
      await insertUser("u2", "Bob", "invisible");
      const adId = await insertAd("u2");

      const result = await loader(
        makeArgs({
          viewerId: "u1",
          targetUserId: "u2",
          request: adRequest(adId),
        }),
      );
      expect(result).toMatchObject({ classifiedAd: { id: adId } });

      await expect(
        loader(makeArgs({ viewerId: "u1", targetUserId: "u2" })),
      ).rejects.toMatchObject({ status: 404 });
    });

    it("throws 404 for a missing, closed, own or someone else's ad", async () => {
      await insertUser("u1", "Alice");
      await insertUser("u2", "Bob", "public");
      await insertUser("u3", "Carol", "public");
      const fulfilled = await insertAd("u2", { status: "fulfilled" });
      const others = await insertAd("u3");
      const own = await insertAd("u1");

      for (const adId of ["9999", "abc", fulfilled, others, own]) {
        await expect(
          loader(
            makeArgs({
              viewerId: "u1",
              targetUserId: "u2",
              request: adRequest(adId),
            }),
          ),
        ).rejects.toMatchObject({ status: 404 });
      }
    });

    it("still blocks a deactivated poster", async () => {
      await insertUser("u1", "Alice");
      await insertUser("u2", "Bob", "invisible");
      const adId = await insertAd("u2");
      await db
        .update(userTable)
        .set({ banned: true })
        .where(eq(userTable.id, "u2"));

      await expect(
        loader(
          makeArgs({
            viewerId: "u1",
            targetUserId: "u2",
            request: adRequest(adId),
          }),
        ),
      ).rejects.toMatchObject({ status: 404 });
    });

    it("keeps the ad's thread separate from the pair's general thread", async () => {
      await insertUser("u1", "Alice");
      await insertUser("u2", "Bob", "public");
      const general = await startConversationWithMessage("u1", "u2", "Hi");
      if ("error" in general) throw new Error(general.error);
      const adId = await insertAd("u2");

      // An existing general thread isn't reused for the ad...
      const fresh = await loader(
        makeArgs({
          viewerId: "u1",
          targetUserId: "u2",
          request: adRequest(adId),
        }),
      );
      expect(fresh).not.toBeInstanceOf(Response);

      // ...but once there's a thread about the ad, that's where it goes.
      const adThread = await startConversationWithMessage(
        "u1",
        "u2",
        "About the ad",
        { classifiedAdId: adId },
      );
      if ("error" in adThread) throw new Error(adThread.error);
      expect(adThread.conversationId).not.toBe(general.conversationId);

      const redirected = (await loader(
        makeArgs({
          viewerId: "u1",
          targetUserId: "u2",
          request: adRequest(adId),
        }),
      )) as Response;
      expect(redirected.headers.get("Location")).toBe(
        `/messages/${adThread.conversationId}`,
      );
    });
  });

  it("throws 400 when messaging yourself", async () => {
    await insertUser("u1", "Alice");

    await expect(
      loader(makeArgs({ viewerId: "u1", targetUserId: "u1" })),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("throws 404 when the recipient's profile isn't visible to the viewer", async () => {
    await insertUser("u1", "Alice");
    await insertUser("u2", "Bob", "invisible");

    await expect(
      loader(makeArgs({ viewerId: "u1", targetUserId: "u2" })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("throws 404 for a nonexistent recipient", async () => {
    await insertUser("u1", "Alice");

    await expect(
      loader(makeArgs({ viewerId: "u1", targetUserId: "missing" })),
    ).rejects.toMatchObject({ status: 404 });
  });
});

// ── action ────────────────────────────────────────────────────────────────────

describe("messages/new action", () => {
  it("creates the conversation, sends the message, and redirects to the real thread", async () => {
    await insertUser("u1", "Alice");
    await insertUser("u2", "Bob", "public");

    const result = (await action(
      makeArgs({
        viewerId: "u1",
        targetUserId: "u2",
        request: makePostRequest({ _action: "reply", body: "Hi Bob" }),
      }),
    )) as Response;

    expect(result.status).toBe(302);
    const location = result.headers.get("Location")!;
    expect(location).toMatch(/^\/messages\/\d+$/);

    const [message] = await db.select({ body: messages.body }).from(messages);
    expect(message.body).toBe("Hi Bob");
  });

  describe("with ?ad=", () => {
    async function insertAd(posterId: string) {
      const [category] = await db
        .insert(classifiedCategories)
        .values({ name: "Gear" })
        .returning({ id: classifiedCategories.id });
      const [ad] = await db
        .insert(classifiedAds)
        .values({
          posterId,
          categoryId: category.id,
          title: "Wanted: bass",
          description: "Text",
        })
        .returning({ id: classifiedAds.id });
      return ad.id;
    }

    it("starts a thread linked to the ad, even with an invisible poster", async () => {
      await insertUser("u1", "Alice");
      await insertUser("u2", "Bob", "invisible");
      const adId = await insertAd("u2");

      const result = (await action(
        makeArgs({
          viewerId: "u1",
          targetUserId: "u2",
          request: makePostRequest(
            { _action: "reply", body: "I have a bass" },
            `http://localhost/messages/new/u2?ad=${adId}`,
          ),
        }),
      )) as Response;

      const conversationId = Number(
        result.headers.get("Location")!.split("/").pop(),
      );
      const [conversation] = await db
        .select({ classifiedAdId: conversations.classifiedAdId })
        .from(conversations)
        .where(eq(conversations.id, conversationId));
      expect(conversation.classifiedAdId).toBe(adId);
    });

    it("can't be used to message an invisible member without their ad", async () => {
      await insertUser("u1", "Alice");
      await insertUser("u2", "Bob", "invisible");
      await insertUser("u3", "Carol", "public");
      const othersAd = await insertAd("u3");

      await expect(
        action(
          makeArgs({
            viewerId: "u1",
            targetUserId: "u2",
            request: makePostRequest(
              { _action: "reply", body: "Hi" },
              `http://localhost/messages/new/u2?ad=${othersAd}`,
            ),
          }),
        ),
      ).rejects.toMatchObject({ status: 404 });
      expect(await db.select().from(messages)).toHaveLength(0);
    });
  });

  it("returns an error instead of sending an empty message", async () => {
    await insertUser("u1", "Alice");
    await insertUser("u2", "Bob", "public");

    const result = await action(
      makeArgs({
        viewerId: "u1",
        targetUserId: "u2",
        request: makePostRequest({ _action: "reply", body: "   " }),
      }),
    );

    expect(result).toEqual({ error: "Message can't be empty" });
  });

  it("throws 404 when the sender can't see the recipient's profile", async () => {
    await insertUser("u1", "Alice");
    await insertUser("u2", "Bob", "invisible");

    await expect(
      action(
        makeArgs({
          viewerId: "u1",
          targetUserId: "u2",
          request: makePostRequest({ _action: "reply", body: "Hi" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("throws 400 for an unknown action type", async () => {
    await insertUser("u1", "Alice");
    await insertUser("u2", "Bob", "public");

    await expect(
      action(
        makeArgs({
          viewerId: "u1",
          targetUserId: "u2",
          request: makePostRequest({ _action: "bogus" }),
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
