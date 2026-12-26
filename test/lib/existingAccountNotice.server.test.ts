import { describe, it, expect } from "vitest";
import { sentMail } from "~/test/mail";

const { sendExistingAccountNotice } =
  await import("~/lib/existingAccountNotice.server");

describe("sendExistingAccountNotice", () => {
  it("emails the address with links to log in or reset the password", async () => {
    await sendExistingAccountNotice(
      "performer@example.com",
      "https://staging.example.com",
    );

    expect(sentMail).toHaveLength(1);
    const sent = sentMail[0];
    expect(sent.to).toBe("performer@example.com");
    expect(sent.subject).toBe(
      "You already have an account on songwritersinseattle.com",
    );
    expect(sent.html).toContain("https://staging.example.com/login");
    expect(sent.html).toContain("https://staging.example.com/forgot-password");
  });

  it("falls back to the production origin when none is given", async () => {
    await sendExistingAccountNotice("performer@example.com");

    expect(sentMail[0].html).toContain(
      "https://www.songwritersinseattle.com/login",
    );
  });
});
