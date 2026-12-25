import { vi, describe, it, expect } from "vitest";
import { readDbContext } from "~/lib/db-context";
import { APIError } from "better-auth";
import type { FetcherSubmitFunction } from "react-router";
import { auth } from "~/lib/auth.server";
import { userContext } from "~/lib/auth-context";
import { loader, action } from "~/routes/my-account/security";

vi.mock("react-router", () => ({
  redirect: (url: string) =>
    new Response(null, { status: 302, headers: { Location: url } }),
  useFetcher: () => ({
    state: "idle",
    data: undefined,
    submit: vi.fn<FetcherSubmitFunction>(),
  }),
  // auth-context.ts calls this at module load time to mint userContext /
  // sessionContext keys — a plain object is all a test needs it to be.
  createContext: () => ({}),
}));

vi.mock("~/components/Box", () => ({ Box: () => null }));
vi.mock("~/components/Forms", () => ({
  Form: () => null,
  TextField: () => null,
}));

vi.mock("~/lib/auth.server", () => ({
  auth: {
    api: {
      setPassword: vi.fn<typeof auth.api.setPassword>(),
      changePassword: vi.fn<typeof auth.api.changePassword>(),
      changeEmail: vi.fn<typeof auth.api.changeEmail>(),
      listPasskeys: vi.fn<typeof auth.api.listPasskeys>(),
      deletePasskey: vi.fn<typeof auth.api.deletePasskey>(),
    },
  },
}));

const mockSetPassword = vi.mocked(auth.api.setPassword);
const mockChangePassword = vi.mocked(auth.api.changePassword);
const mockChangeEmail = vi.mocked(auth.api.changeEmail);
const mockListPasskeys = vi.mocked(auth.api.listPasskeys);
const mockDeletePasskey = vi.mocked(auth.api.deletePasskey);

// ── db setup ─────────────────────────────────────────────────────────────────

import {
  user as userTable,
  account as accountTable,
} from "~/lib/db/authSchema";
import { db, setupDb, teardownDb, resetDb, rollbackDb } from "~/test/db";
import { beforeAll, afterAll, beforeEach, afterEach } from "vitest";

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetDb);
beforeEach(() => {
  vi.clearAllMocks();
  mockListPasskeys.mockResolvedValue([]);
});
afterEach(rollbackDb);

// requireAuthMiddleware (tested in auth-middleware.test.ts) is what actually
// enforces "must be logged in" for this route in production — it runs on
// the parent layout before the loader/action below ever get a chance to.
// Here we just need a context carrying the authenticated user the
// middleware would have set.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(
  request = new Request("http://localhost/my-account/security"),
  userId = "u1",
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const context = new Map();
  context.set(readDbContext, db);
  context.set(userContext, { id: userId });
  return { request, params: {}, context };
}

// ── loader ────────────────────────────────────────────────────────────────────

describe("my-account/security loader", () => {
  it("reports hasPassword: false when the user has no credential account", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await loader(makeArgs());

    expect(result).toMatchObject({ hasPassword: false });
  });

  it("reports hasPassword: true when the user has a credential account", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });
    await db.insert(accountTable).values({
      id: "a1",
      accountId: "u1",
      providerId: "credential",
      issuer: "local:credential",
      userId: "u1",
      password: "hashed",
    });

    const result = await loader(makeArgs());

    expect(result).toMatchObject({ hasPassword: true });
  });

  it("includes the passkeys returned by auth.api.listPasskeys", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });
    mockListPasskeys.mockResolvedValue([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: "p1", name: "My phone", createdAt: new Date(0) } as any,
    ]);

    const result = await loader(makeArgs());

    expect(result).toMatchObject({
      passkeys: [{ id: "p1", name: "My phone" }],
    });
  });

  it("reports emailChangeLinkError: null when there is no ?error= param", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await loader(makeArgs());

    expect(result).toMatchObject({ emailChangeLinkError: null });
  });

  it("translates a known ?error= code from a verify-email redirect into a message", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await loader(
      makeArgs(
        new Request("http://localhost/my-account/security?error=TOKEN_EXPIRED"),
      ),
    );

    expect(result).toMatchObject({
      emailChangeLinkError:
        "That confirmation link has expired. Please request the email change again.",
    });
  });

  it("falls back to a generic message for an unrecognized ?error= code", async () => {
    await db
      .insert(userTable)
      .values({ id: "u1", name: "Alice", email: "alice@example.com" });

    const result = await loader(
      makeArgs(
        new Request("http://localhost/my-account/security?error=SOMETHING_NEW"),
      ),
    );

    expect(result).toMatchObject({
      emailChangeLinkError:
        "That confirmation link didn't work. Please try changing your email again.",
    });
  });
});

// ── action ────────────────────────────────────────────────────────────────────

function makePostRequest(fields: Record<string, string>): Request {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return new Request("http://localhost/my-account/security", {
    method: "POST",
    body: formData,
  });
}

describe("my-account/security action — changePassword", () => {
  it("calls setPassword when no current password is submitted", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockSetPassword.mockResolvedValue({ status: true } as any);

    const request = makePostRequest({
      _action: "changePassword",
      newPassword: "s3cr3t123",
    });
    const result = await action(makeArgs(request));

    expect(mockSetPassword).toHaveBeenCalledWith({
      headers: request.headers,
      body: { newPassword: "s3cr3t123" },
    });
    expect(mockChangePassword).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("calls changePassword when a current password is submitted", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockChangePassword.mockResolvedValue({ token: null } as any);

    const request = makePostRequest({
      _action: "changePassword",
      newPassword: "n3wPassword1",
      currentPassword: "oldPassword1",
    });
    const result = await action(makeArgs(request));

    expect(mockChangePassword).toHaveBeenCalledWith({
      headers: request.headers,
      body: { newPassword: "n3wPassword1", currentPassword: "oldPassword1" },
    });
    expect(mockSetPassword).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("returns { error } when better-auth throws an APIError", async () => {
    mockSetPassword.mockRejectedValue(
      new APIError("BAD_REQUEST", { message: "Password is too short" }),
    );

    const result = await action(
      makeArgs(
        makePostRequest({
          _action: "changePassword",
          newPassword: "short",
        }),
      ),
    );

    expect(result).toEqual({ error: "Password is too short" });
  });

  it("rethrows non-APIError errors", async () => {
    mockSetPassword.mockRejectedValue(new Error("boom"));

    await expect(
      action(
        makeArgs(
          makePostRequest({
            _action: "changePassword",
            newPassword: "s3cr3t123",
          }),
        ),
      ),
    ).rejects.toThrow("boom");
  });
});

describe("my-account/security action — deletePasskey", () => {
  it("calls auth.api.deletePasskey with the submitted id", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockDeletePasskey.mockResolvedValue({ status: true } as any);

    const request = makePostRequest({ _action: "deletePasskey", id: "p1" });
    const result = await action(makeArgs(request));

    expect(mockDeletePasskey).toHaveBeenCalledWith({
      headers: request.headers,
      body: { id: "p1" },
    });
    expect(result).toEqual({ passkeySuccess: true });
  });

  it("returns { passkeyError } when better-auth throws an APIError", async () => {
    mockDeletePasskey.mockRejectedValue(
      new APIError("NOT_FOUND", { message: "Passkey not found" }),
    );

    const result = await action(
      makeArgs(makePostRequest({ _action: "deletePasskey", id: "missing" })),
    );

    expect(result).toEqual({ passkeyError: "Passkey not found" });
  });
});

describe("my-account/security action — changeEmail", () => {
  it("calls auth.api.changeEmail with the submitted address", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockChangeEmail.mockResolvedValue({ status: true } as any);

    const request = makePostRequest({
      _action: "changeEmail",
      newEmail: "new@example.com",
    });
    const result = await action(makeArgs(request));

    expect(mockChangeEmail).toHaveBeenCalledWith({
      headers: request.headers,
      body: {
        newEmail: "new@example.com",
        callbackURL: "/my-account/security",
      },
    });
    expect(result).toEqual({ emailChangeSuccess: true });
  });

  it("returns { emailChangeError } when better-auth throws an APIError", async () => {
    mockChangeEmail.mockRejectedValue(
      new APIError("UNPROCESSABLE_ENTITY", {
        message: "Couldn't update your email",
      }),
    );

    const result = await action(
      makeArgs(
        makePostRequest({
          _action: "changeEmail",
          newEmail: "taken@example.com",
        }),
      ),
    );

    expect(result).toEqual({ emailChangeError: "Couldn't update your email" });
  });

  it("rethrows non-APIError errors", async () => {
    mockChangeEmail.mockRejectedValue(new Error("boom"));

    await expect(
      action(
        makeArgs(
          makePostRequest({
            _action: "changeEmail",
            newEmail: "new@example.com",
          }),
        ),
      ),
    ).rejects.toThrow("boom");
  });
});
