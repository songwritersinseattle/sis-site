import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { ResetPassword } from "~/emails/templates/ResetPassword.server";

describe("ResetPassword", () => {
  it("links the reset url in both html and text", async () => {
    const url =
      "https://www.songwritersinseattle.com/reset-password?token=abc123";
    const { html, text } = await renderEmail(<ResetPassword url={url} />);

    expect(html).toContain("<html");
    expect(html).toContain(`href="${url}"`);
    expect(text).toContain(url);
  });
});
