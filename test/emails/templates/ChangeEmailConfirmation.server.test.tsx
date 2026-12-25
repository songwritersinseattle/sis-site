import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { ChangeEmailConfirmation } from "~/emails/templates/ChangeEmailConfirmation.server";

describe("ChangeEmailConfirmation", () => {
  it("shows both addresses and links the confirmation url in html and text", async () => {
    const url =
      "https://www.songwritersinseattle.com/change-email?token=abc123";
    const { html, text } = await renderEmail(
      <ChangeEmailConfirmation
        oldEmail="old@example.com"
        newEmail="new@example.com"
        url={url}
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain(`href="${url}"`);
    expect(html).toContain("old@example.com");
    expect(html).toContain("new@example.com");

    expect(text).toContain("old@example.com");
    expect(text).toContain("new@example.com");
    expect(text).toContain(url);
  });
});
