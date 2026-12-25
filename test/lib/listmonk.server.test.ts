import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "~/lib/env";
import { enqueueListmonkSync } from "~/lib/listmonk.server";

const { performMock } = vi.hoisted(() => ({
  performMock: vi.fn<(payload: unknown) => Promise<void>>(),
}));

vi.mock("~/jobs/syncListmonkSubscriber", () => ({
  syncListmonkSubscriberJob: { perform: performMock },
}));

beforeEach(() => {
  performMock.mockClear();
});

describe("enqueueListmonkSync", () => {
  it("does nothing when Listmonk isn't configured", async () => {
    await enqueueListmonkSync({
      email: "alice@example.com",
      name: "Alice",
      mailingListOptIn: true,
    });

    expect(performMock).not.toHaveBeenCalled();
  });

  describe("when configured", () => {
    beforeEach(() => {
      env.LISTMONK_URL = "https://listmonk.example.com";
      env.LISTMONK_API_USER = "sis-site";
      env.LISTMONK_API_KEY = "test-token";
      env.LISTMONK_LIST_ID = "3";
    });

    it("performs the sync job", async () => {
      await enqueueListmonkSync({
        email: "alice@example.com",
        name: "Alice",
        mailingListOptIn: true,
      });

      expect(performMock).toHaveBeenCalledTimes(1);
      expect(performMock).toHaveBeenCalledWith({
        email: "alice@example.com",
        name: "Alice",
        mailingListOptIn: true,
      });
    });
  });
});
