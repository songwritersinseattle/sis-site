import { vi, describe, it, expect, beforeEach } from "vitest";
import { auth } from "~/lib/auth.server";
import { loader, action } from "~/routes/api/auth";

vi.mock("~/lib/auth.server", () => ({
  auth: { handler: vi.fn<typeof auth.handler>() },
}));

const mockHandler = vi.mocked(auth.handler);

beforeEach(() => {
  vi.clearAllMocks();
  mockHandler.mockResolvedValue(new Response(null, { status: 200 }));
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeArgs(request: Request): any {
  return { request, params: {}, context: new Map() };
}

describe("api/auth loader", () => {
  it("backfills a default callbackURL on /verify-email requests missing one", async () => {
    await loader(
      makeArgs(new Request("http://localhost/api/auth/verify-email?token=abc")),
    );

    const calledWith = mockHandler.mock.calls[0][0];
    const url = new URL(calledWith.url);
    expect(url.searchParams.get("token")).toBe("abc");
    expect(url.searchParams.get("callbackURL")).toBe("/my-account/security");
  });

  it("leaves an explicit callbackURL alone", async () => {
    await loader(
      makeArgs(
        new Request(
          "http://localhost/api/auth/verify-email?token=abc&callbackURL=%2Fsomewhere-else",
        ),
      ),
    );

    const calledWith = mockHandler.mock.calls[0][0];
    const url = new URL(calledWith.url);
    expect(url.searchParams.get("callbackURL")).toBe("/somewhere-else");
  });

  it("leaves other Better Auth routes untouched", async () => {
    const request = new Request("http://localhost/api/auth/session");
    await loader(makeArgs(request));

    expect(mockHandler).toHaveBeenCalledWith(request);
  });
});

describe("api/auth action", () => {
  it("passes the request straight through to auth.handler", async () => {
    const request = new Request("http://localhost/api/auth/sign-in/email", {
      method: "POST",
    });
    await action(makeArgs(request));

    expect(mockHandler).toHaveBeenCalledWith(request);
  });
});
