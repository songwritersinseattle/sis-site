import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { VerifyEmail } from "~/emails/templates/VerifyEmail.server";

describe("VerifyEmail", () => {
  it("links the verification url in both html and text", async () => {
    const url =
      "https://www.songwritersinseattle.com/verify-email?token=abc123";
    const { html, text } = await renderEmail(<VerifyEmail url={url} />);

    expect(html).toContain("<html");
    expect(html).toContain(`href="${url}"`);
    expect(text).toContain(url);
  });
});
