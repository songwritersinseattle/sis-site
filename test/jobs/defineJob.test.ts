import { afterEach, describe, expect, it, vi } from "vitest";
import type { JobProducer } from "@ballast-js/jobs";
import { withJobProducer } from "@ballast-js/jobs/testing";
import { withJobAdapter } from "~/test/env";
import { defineJob } from "~/jobs/defineJob";
import { errors } from "~/lib/errors";

// The queue itself is tested in @ballast-js/jobs; this is how the app wires it.

afterEach(() => vi.restoreAllMocks());

describe("this app's job queue", () => {
  it('does nothing under "test", this suite\'s default', async () => {
    const handler = vi.fn<(payload: unknown) => Promise<void>>();

    await defineJob({ name: "test-adapter-job", handler }).perform("payload");

    expect(handler).not.toHaveBeenCalled();
  });

  it('runs the handler with the app\'s context under "async"', async () => {
    const handler = vi.fn<(payload: unknown, ctx: unknown) => Promise<void>>();
    const job = defineJob({ name: "async-adapter-job", handler });

    await withJobAdapter("async", () => job.perform("payload"));

    await vi.waitFor(() =>
      expect(handler).toHaveBeenCalledWith(
        "payload",
        expect.objectContaining({ listmonk: null }),
      ),
    );
  });

  it("logs a failure and passes it to the error reporter", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const reporter = vi.spyOn(errors, "report").mockImplementation(() => {});
    const error = new Error("boom");
    const job = defineJob({
      name: "failing-job",
      handler: async () => {
        throw error;
      },
    });

    await withJobAdapter("async", () => job.perform(null));

    await vi.waitFor(() => expect(reporter).toHaveBeenCalledWith(error));
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("failing-job"),
      error,
    );
  });

  it('leaves "sqs" to the producer Ballast provides', async () => {
    const perform = vi.fn<JobProducer["perform"]>(async () => {});
    const job = defineJob({
      name: "sqs-adapter-job",
      handler: vi.fn<() => Promise<void>>(),
    });

    await withJobProducer({ perform }, () =>
      withJobAdapter("sqs", () => job.perform({ foo: "bar" })),
    );

    expect(perform).toHaveBeenCalledWith(
      expect.objectContaining({ jobName: "sqs-adapter-job" }),
    );
  });
});
