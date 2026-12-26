import { beforeEach, describe, expect, it } from "vitest";
import { queue } from "~/test/jobs";
import { env } from "~/lib/env";
import { enqueueListmonkSync } from "~/lib/listmonk.server";

describe("enqueueListmonkSync", () => {
  it("does nothing when Listmonk isn't configured", async () => {
    await enqueueListmonkSync({
      email: "alice@example.com",
      name: "Alice",
      mailingListOptIn: true,
    });

    expect(queue.queued).toEqual([]);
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

      expect(queue.queued).toEqual([
        {
          jobName: "syncListmonkSubscriber",
          payload: {
            email: "alice@example.com",
            name: "Alice",
            mailingListOptIn: true,
          },
        },
      ]);
    });
  });
});
