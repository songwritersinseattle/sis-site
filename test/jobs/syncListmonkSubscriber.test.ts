import {
  afterEach,
  beforeAll,
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { setupDb, teardownDb, resetDb, rollbackDb, db } from "~/test/db";
import { syncListmonkSubscriberJob } from "~/jobs/syncListmonkSubscriber";
import { mockSendMail } from "~/test/mailTransport";

// This job's handler never touches ctx.db (it only calls Listmonk's HTTP
// API), but JobContext requires a real Db value to type-check — using the
// real test db here (unused by the code under test) keeps that honest
// without a cast.
beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

// syncListmonkSubscriber.ts always calls fetch with a concrete
// { method, headers, body } RequestInit — narrower than fetch's general
// RequestInit type.
type ListmonkRequestInit = {
  method: string;
  headers: Record<string, string>;
  body: string;
};

const listmonk = {
  url: "https://listmonk.example.com",
  apiUser: "sis-site",
  apiKey: "test-token",
  listId: "3",
};

describe("syncListmonkSubscriberJob.handler", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does nothing for an opted-out member who was never synced", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { results: [] } }));

    await syncListmonkSubscriberJob.handler(
      { email: "alice@example.com", name: "Alice", mailingListOptIn: false },
      {
        db,
        mailTransport: { sendMail: mockSendMail() },
        listmonk,
      },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0].toString()).toContain(
      "/api/subscribers?query=",
    );
  });

  it("creates a subscriber on the mailing list when opting in for the first time", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: { results: [] } }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 42 } }));

    await syncListmonkSubscriberJob.handler(
      { email: "alice@example.com", name: "Alice", mailingListOptIn: true },
      {
        db,
        mailTransport: { sendMail: mockSendMail() },
        listmonk,
      },
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [postUrl, postInit] = fetchMock.mock.calls[1] as [
      URL,
      ListmonkRequestInit,
    ];
    expect(postUrl.toString()).toBe(
      "https://listmonk.example.com/api/subscribers",
    );
    expect(postInit.method).toBe("POST");
    expect(postInit.headers.Authorization).toBe(
      `Basic ${Buffer.from("sis-site:test-token").toString("base64")}`,
    );
    const postBody = JSON.parse(postInit.body);
    expect(postBody).toMatchObject({
      email: "alice@example.com",
      name: "Alice",
      status: "enabled",
      lists: [3],
    });
    // Must not preconfirm, or Listmonk won't send its double opt-in
    // confirmation email for lists configured that way.
    expect(postBody).not.toHaveProperty("preconfirm_subscriptions");
  });

  it("adds the existing subscriber back onto the list when re-opting in", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: { results: [{ id: 7 }] } }))
      .mockResolvedValueOnce(jsonResponse({}));

    await syncListmonkSubscriberJob.handler(
      {
        email: "alice@example.com",
        name: "Alice Updated",
        mailingListOptIn: true,
      },
      {
        db,
        mailTransport: { sendMail: mockSendMail() },
        listmonk,
      },
    );

    const [putUrl, putInit] = fetchMock.mock.calls[1] as [
      URL,
      ListmonkRequestInit,
    ];
    expect(putUrl.toString()).toBe(
      "https://listmonk.example.com/api/subscribers/7",
    );
    expect(putInit.method).toBe("PUT");
    expect(JSON.parse(putInit.body)).toMatchObject({
      name: "Alice Updated",
      lists: [3],
    });
  });

  it("clears list membership for an existing subscriber who opts out", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: { results: [{ id: 7 }] } }))
      .mockResolvedValueOnce(jsonResponse({}));

    await syncListmonkSubscriberJob.handler(
      { email: "alice@example.com", name: "Alice", mailingListOptIn: false },
      {
        db,
        mailTransport: { sendMail: mockSendMail() },
        listmonk,
      },
    );

    const [putUrl, putInit] = fetchMock.mock.calls[1] as [
      URL,
      ListmonkRequestInit,
    ];
    expect(putUrl.toString()).toBe(
      "https://listmonk.example.com/api/subscribers/7",
    );
    expect(JSON.parse(putInit.body)).toMatchObject({ lists: [] });
  });

  it("throws when the Listmonk API returns an error", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ message: "unauthorized" }, false, 401),
    );

    await expect(
      syncListmonkSubscriberJob.handler(
        { email: "alice@example.com", name: "Alice", mailingListOptIn: true },
        {
          db,
          mailTransport: { sendMail: mockSendMail() },
          listmonk,
        },
      ),
    ).rejects.toThrow(/401/);
  });
});
