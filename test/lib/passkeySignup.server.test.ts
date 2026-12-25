import { describe, it, expect, vi } from "vitest";
import {
  parsePasskeySignupContext,
  resolvePasskeySignupUser,
  createPasskeySignupUser,
} from "~/lib/passkeySignup.server";

function contextJson(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    name: "Jamie",
    email: "jamie@example.com",
    turnstileToken: "good-token",
    ...overrides,
  });
}

describe("parsePasskeySignupContext", () => {
  it("parses a valid context payload", () => {
    expect(parsePasskeySignupContext(contextJson())).toEqual({
      name: "Jamie",
      email: "jamie@example.com",
      turnstileToken: "good-token",
    });
  });

  it("rejects a missing context", () => {
    expect(() => parsePasskeySignupContext(null)).toThrow(
      "Name and email are required",
    );
    expect(() => parsePasskeySignupContext(undefined)).toThrow(
      "Name and email are required",
    );
  });

  it("rejects malformed JSON", () => {
    expect(() => parsePasskeySignupContext("{not json")).toThrow(
      "Name and email are required",
    );
  });

  it("rejects a payload missing required fields", () => {
    expect(() =>
      parsePasskeySignupContext(JSON.stringify({ name: "Jamie" })),
    ).toThrow("Name and email are required");
  });

  it("rejects an invalid email", () => {
    expect(() =>
      parsePasskeySignupContext(contextJson({ email: "not-an-email" })),
    ).toThrow("Name and email are required");
  });

  it("turnstileToken is optional", () => {
    const result = parsePasskeySignupContext(
      JSON.stringify({ name: "Jamie", email: "jamie@example.com" }),
    );
    expect(result.turnstileToken).toBeUndefined();
  });

  it("accepts an empty-string turnstileToken (#261: the client's default state before a widget ever produces one)", () => {
    const result = parsePasskeySignupContext(
      contextJson({ turnstileToken: "" }),
    );
    expect(result.turnstileToken).toBe("");
  });
});

describe("resolvePasskeySignupUser", () => {
  it("returns a placeholder identity for a new, captcha-verified signup", async () => {
    const findUserByEmail = vi
      .fn<(email: string) => Promise<unknown>>()
      .mockResolvedValue(null);
    const verifyTurnstileToken = vi
      .fn<(token: string) => Promise<boolean>>()
      .mockResolvedValue(true);

    const result = await resolvePasskeySignupUser(contextJson(), {
      findUserByEmail,
      verifyTurnstileToken,
    });

    expect(result).toMatchObject({ name: "Jamie", displayName: "Jamie" });
    expect(typeof result.id).toBe("string");
    expect(findUserByEmail).toHaveBeenCalledWith("jamie@example.com");
    expect(verifyTurnstileToken).toHaveBeenCalledWith("good-token");
  });

  it("still calls verifyTurnstileToken (with an empty string) when the context has no token, rather than rejecting locally", async () => {
    // Turnstile isn't configured in local dev, so the signup form never
    // renders a widget and never has a real token to send — the "is this
    // required" decision has to live entirely in verifyTurnstileToken
    // (which knows whether Turnstile is configured), not here, or every
    // passkey signup would 400 in that environment.
    const findUserByEmail = vi
      .fn<(email: string) => Promise<unknown>>()
      .mockResolvedValue(null);
    const verifyTurnstileToken = vi
      .fn<(token: string) => Promise<boolean>>()
      .mockResolvedValue(true);

    const result = await resolvePasskeySignupUser(
      contextJson({ turnstileToken: undefined }),
      { findUserByEmail, verifyTurnstileToken },
    );

    expect(result).toMatchObject({ name: "Jamie" });
    expect(verifyTurnstileToken).toHaveBeenCalledWith("");
  });

  it("rejects when the captcha token doesn't verify (e.g. Turnstile configured, no token sent)", async () => {
    const findUserByEmail = vi
      .fn<(email: string) => Promise<unknown>>()
      .mockResolvedValue(null);
    const verifyTurnstileToken = vi
      .fn<(token: string) => Promise<boolean>>()
      .mockImplementation((token) => Promise.resolve(token.length > 0));

    await expect(
      resolvePasskeySignupUser(contextJson({ turnstileToken: undefined }), {
        findUserByEmail,
        verifyTurnstileToken,
      }),
    ).rejects.toMatchObject({ status: "BAD_REQUEST" });
    expect(findUserByEmail).not.toHaveBeenCalled();
  });

  it("rejects when the captcha token fails verification", async () => {
    const findUserByEmail = vi
      .fn<(email: string) => Promise<unknown>>()
      .mockResolvedValue(null);
    const verifyTurnstileToken = vi
      .fn<(token: string) => Promise<boolean>>()
      .mockResolvedValue(false);

    await expect(
      resolvePasskeySignupUser(contextJson(), {
        findUserByEmail,
        verifyTurnstileToken,
      }),
    ).rejects.toMatchObject({ status: "BAD_REQUEST" });
    expect(findUserByEmail).not.toHaveBeenCalled();
  });

  it("rejects when the email is already registered", async () => {
    const findUserByEmail = vi
      .fn<(email: string) => Promise<unknown>>()
      .mockResolvedValue({ id: "existing" });
    const verifyTurnstileToken = vi
      .fn<(token: string) => Promise<boolean>>()
      .mockResolvedValue(true);

    await expect(
      resolvePasskeySignupUser(contextJson(), {
        findUserByEmail,
        verifyTurnstileToken,
      }),
    ).rejects.toMatchObject({ status: "UNPROCESSABLE_ENTITY" });
  });
});

describe("createPasskeySignupUser", () => {
  it("creates the user and fires off a verification email", async () => {
    const findUserByEmail = vi
      .fn<(email: string) => Promise<unknown>>()
      .mockResolvedValue(null);
    const createUser = vi
      .fn<
        (data: {
          name: string;
          email: string;
          emailVerified: boolean;
        }) => Promise<{ id: string }>
      >()
      .mockResolvedValue({ id: "new-user-id" });
    const sendVerificationEmail = vi
      .fn<(email: string) => Promise<void>>()
      .mockResolvedValue(undefined);

    const result = await createPasskeySignupUser(contextJson(), {
      findUserByEmail,
      createUser,
      sendVerificationEmail,
    });

    expect(result).toEqual({ userId: "new-user-id" });
    expect(createUser).toHaveBeenCalledWith({
      name: "Jamie",
      email: "jamie@example.com",
      emailVerified: false,
    });
    // Fire-and-forget — awaited here only so the assertion isn't racy.
    await Promise.resolve();
    expect(sendVerificationEmail).toHaveBeenCalledWith("jamie@example.com");
  });

  it("rejects when the email is already registered (race with resolveUser's check)", async () => {
    const findUserByEmail = vi
      .fn<(email: string) => Promise<unknown>>()
      .mockResolvedValue({ id: "existing" });
    const createUser =
      vi.fn<
        (data: {
          name: string;
          email: string;
          emailVerified: boolean;
        }) => Promise<{ id: string }>
      >();
    const sendVerificationEmail = vi.fn<(email: string) => Promise<void>>();

    await expect(
      createPasskeySignupUser(contextJson(), {
        findUserByEmail,
        createUser,
        sendVerificationEmail,
      }),
    ).rejects.toMatchObject({ status: "UNPROCESSABLE_ENTITY" });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("doesn't fail the signup when sending the verification email fails", async () => {
    const findUserByEmail = vi
      .fn<(email: string) => Promise<unknown>>()
      .mockResolvedValue(null);
    const createUser = vi
      .fn<
        (data: {
          name: string;
          email: string;
          emailVerified: boolean;
        }) => Promise<{ id: string }>
      >()
      .mockResolvedValue({ id: "new-user-id" });
    const sendVerificationEmail = vi
      .fn<(email: string) => Promise<void>>()
      .mockRejectedValue(new Error("SES is down"));
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const result = await createPasskeySignupUser(contextJson(), {
      findUserByEmail,
      createUser,
      sendVerificationEmail,
    });

    expect(result).toEqual({ userId: "new-user-id" });
    await Promise.resolve();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
