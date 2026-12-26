import { beforeEach, describe, expect, it } from "vitest";
import { recordingProducer } from "~/test/jobs";
import { env } from "~/lib/env";
import { enqueueListmonkSync } from "~/lib/listmonk.server";

const { perform, watch, queued } = recordingProducer();

beforeEach(() => {
  perform.mockClear();
});

describe("enqueueListmonkSync", () => {
  it("does nothing when Listmonk isn't configured", async () => {
    await watch(() =>
      enqueueListmonkSync({
        email: "alice@example.com",
        name: "Alice",
        mailingListOptIn: true,
      }),
    );

    expect(queued()).toEqual([]);
  });

  describe("when configured", () => {
    beforeEach(() => {
      env.LISTMONK_URL = "https://listmonk.example.com";
      env.LISTMONK_API_USER = "sis-site";
      env.LISTMONK_API_KEY = "test-token";
      env.LISTMONK_LIST_ID = "3";
    });

    it("performs the sync job", async () => {
      await watch(() =>
        enqueueListmonkSync({
          email: "alice@example.com",
          name: "Alice",
          mailingListOptIn: true,
        }),
      );

      expect(queued()).toEqual([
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
