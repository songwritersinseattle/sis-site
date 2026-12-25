import { describe, it, expect, vi, beforeEach } from "vitest";
import { DrizzleQueryError } from "drizzle-orm";
import { testAdapter, type TestAdapter } from "@ballast-js/errors";
import { errors } from "~/lib/errors";
import { logAuthMessage } from "~/lib/authLogging.server";

let reported: TestAdapter;

beforeEach(() => {
  vi.clearAllMocks();
  reported = testAdapter();
  errors.use(reported);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("logAuthMessage", () => {
  it("reports an error better-auth caught and logged", () => {
    const error = new Error("Multiple accounts match the same accountId");

    logAuthMessage("error", "Better auth was unable to query", error);

    expect(reported.reports).toEqual([
      { error, context: { tags: { area: "auth" } } },
    ]);
    expect(console.error).toHaveBeenCalledWith(
      "[Better Auth] Better auth was unable to query",
      error,
    );
  });

  it("doesn't report routine sign-in mistakes", () => {
    logAuthMessage("error", "Invalid password");
    logAuthMessage("warn", "Something odd", new Error("odd"));

    expect(reported.reports).toEqual([]);
    expect(console.warn).toHaveBeenCalled();
  });

  it("reports a failed query without its bound values", () => {
    const cause = new Error("connection terminated");
    const error = new DrizzleQueryError(
      "insert into session (token) values ($1)",
      ["secret-token"],
      cause,
    );

    logAuthMessage("error", "Failed to create session", error);

    expect(reported.reports).toEqual([
      {
        error: cause,
        context: {
          tags: { area: "auth" },
          extra: { query: "insert into session (token) values ($1)" },
        },
      },
    ]);
  });
});
