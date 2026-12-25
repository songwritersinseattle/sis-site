import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockSendMail } = vi.hoisted(() => ({
  mockSendMail: vi.fn<(options: Record<string, unknown>) => Promise<object>>(
    async () => ({}),
  ),
}));

// Same reason as test/lib/events/emails.server.test.ts: the app-wide mail
// transport is built from real SES config at import time.
vi.mock("~/lib/mail.server", () => ({
  mailTransport: { sendMail: mockSendMail },
}));

const { sendExistingAccountNotice } =
  await import("~/lib/existingAccountNotice.server");

beforeEach(() => {
  mockSendMail.mockClear();
});

describe("sendExistingAccountNotice", () => {
  it("emails the address with links to log in or reset the password", async () => {
    await sendExistingAccountNotice(
      "performer@example.com",
      "https://staging.example.com",
    );

    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const sent = mockSendMail.mock.calls[0][0];
    expect(sent.to).toBe("performer@example.com");
    expect(sent.subject).toBe(
      "You already have an account on songwritersinseattle.com",
    );
    expect(sent.html).toContain("https://staging.example.com/login");
    expect(sent.html).toContain("https://staging.example.com/forgot-password");
  });

  it("falls back to the production origin when none is given", async () => {
    await sendExistingAccountNotice("performer@example.com");

    expect(mockSendMail.mock.calls[0][0].html).toContain(
      "https://www.songwritersinseattle.com/login",
    );
  });
});
