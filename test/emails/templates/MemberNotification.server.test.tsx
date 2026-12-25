import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { MemberNotification } from "~/emails/templates/MemberNotification.server";

describe("MemberNotification", () => {
  it("renders both html and text with the body line and CTA", async () => {
    const { html, text } = await renderEmail(
      <MemberNotification
        memberName="Jamie"
        previewText="New comment: Open Mic Night"
        bodyLine='Ada commented on "Open Mic Night", which you’re attending.'
        ctaUrl="https://www.songwritersinseattle.com/events/1"
        ctaLabel="View comment"
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain("https://www.songwritersinseattle.com/events/1");

    expect(text).toContain("Jamie");
    expect(text).toContain("Ada commented on");
    expect(text).toContain("https://www.songwritersinseattle.com/events/1");
    expect(text).toContain("View comment");
  });

  it("renders the quoted text when given", async () => {
    const { text } = await renderEmail(
      <MemberNotification
        memberName="Jamie"
        previewText="New comment: Open Mic Night"
        bodyLine='Ada commented on "Open Mic Night", which you’re attending:'
        quote="Buy cheap watches at spam.example"
        ctaUrl="https://www.songwritersinseattle.com/events/1"
        ctaLabel="View comment"
      />,
    );

    expect(text).toContain("Buy cheap watches at spam.example");
  });
});
