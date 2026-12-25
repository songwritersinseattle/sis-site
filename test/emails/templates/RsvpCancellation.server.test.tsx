import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { RsvpCancellation } from "~/emails/templates/RsvpCancellation.server";

describe("RsvpCancellation", () => {
  it("renders both html and text with the cancellation body line", async () => {
    const { html, text } = await renderEmail(
      <RsvpCancellation
        userName="Jamie"
        previewText="RSVP cancelled: Open Mic Night"
        bodyLine='Your RSVP for "Open Mic Night" on 2027-01-01 has been cancelled.'
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain("Open Mic Night");

    expect(text).toContain("Jamie");
    expect(text).toContain(
      'Your RSVP for "Open Mic Night" on 2027-01-01 has been cancelled.',
    );
  });
});
