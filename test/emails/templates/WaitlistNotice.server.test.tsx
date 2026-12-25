import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { WaitlistNotice } from "~/emails/templates/WaitlistNotice.server";

describe("WaitlistNotice", () => {
  it("renders both html and text with the event details", async () => {
    const { html, text } = await renderEmail(
      <WaitlistNotice
        userName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain("Open Mic Night");

    expect(text).toContain("Jamie");
    expect(text).toContain("Open Mic Night");
    expect(text).toContain("waitlist");
    expect(text).toContain("Friday, January 1, 2027 at 7:00 PM");
  });
});
