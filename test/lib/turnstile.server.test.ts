import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { env } from "~/lib/env";
import { verifyTurnstileToken } from "~/lib/turnstile.server";

// ~/lib/env is the shared test double (see vitest.setup.ts), reset before
// every test, so each test sets the Turnstile secret it needs.
beforeEach(() => {
  env.TURNSTILE_SECRET_KEY = "test-secret";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("verifyTurnstileToken", () => {
  it("returns true when Cloudflare reports success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      }),
    );

    await expect(verifyTurnstileToken("good-token")).resolves.toBe(true);
  });

  it("returns false when Cloudflare reports failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: false }),
      }),
    );

    await expect(verifyTurnstileToken("bad-token")).resolves.toBe(false);
  });

  it("returns false when the siteverify request itself fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, json: () => Promise.resolve({}) }),
    );

    await expect(verifyTurnstileToken("any-token")).resolves.toBe(false);
  });

  it("posts the token and secret to Cloudflare's siteverify endpoint", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ success: true }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await verifyTurnstileToken("my-token");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ secret: "test-secret", response: "my-token" }),
      }),
    );
  });
});

describe("verifyTurnstileToken when Turnstile isn't configured", () => {
  it("passes any token through without calling Cloudflare (e.g. local dev)", async () => {
    env.TURNSTILE_SECRET_KEY = undefined;
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyTurnstileToken("whatever")).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
