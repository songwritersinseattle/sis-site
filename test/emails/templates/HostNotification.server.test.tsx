import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { HostNotification } from "~/emails/templates/HostNotification.server";

describe("HostNotification", () => {
  it("renders both html and text with the body line, date, and CTA", async () => {
    const { html, text } = await renderEmail(
      <HostNotification
        hostName="Host"
        previewText="New RSVP: Open Mic Night"
        bodyLine="Jamie (jamie@example.com) just RSVP'd for: Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        manageUrl="https://www.songwritersinseattle.com/events/1/manage"
        ctaLabel="Manage this event"
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain(
      "https://www.songwritersinseattle.com/events/1/manage",
    );

    expect(text).toContain("Host");
    expect(text).toContain("Jamie (jamie@example.com) just RSVP'd for");
    expect(text).toContain("Friday, January 1, 2027 at 7:00 PM");
    expect(text).toContain(
      "https://www.songwritersinseattle.com/events/1/manage",
    );
  });

  it("omits the date line when dateStr isn't given", async () => {
    const { text } = await renderEmail(
      <HostNotification
        hostName="Host"
        previewText="RSVP cancelled: Open Mic Night"
        bodyLine="Jamie (jamie@example.com) cancelled their RSVP."
        manageUrl="https://www.songwritersinseattle.com/events/1/manage"
        ctaLabel="Manage this event"
      />,
    );

    expect(text).not.toContain("Date:");
  });

  it("renders the quoted text when given", async () => {
    const { text } = await renderEmail(
      <HostNotification
        hostName="Host"
        previewText="New comment: Open Mic Night"
        bodyLine="Jamie commented on Open Mic Night:"
        quote="Buy cheap watches at spam.example"
        manageUrl="https://www.songwritersinseattle.com/events/1"
        ctaLabel="View comment"
      />,
    );

    expect(text).toContain("Buy cheap watches at spam.example");
  });
});
