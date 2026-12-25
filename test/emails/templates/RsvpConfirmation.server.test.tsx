import { describe, it, expect } from "vitest";
import { renderEmail } from "~/emails/render";
import { RsvpConfirmation } from "~/emails/templates/RsvpConfirmation.server";

describe("RsvpConfirmation", () => {
  it("renders both html and text with the event details", async () => {
    const { html, text } = await renderEmail(
      <RsvpConfirmation
        userName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
      />,
    );

    expect(html).toContain("<html");
    expect(html).toContain("Open Mic Night");
    expect(html).toContain("https://www.songwritersinseattle.com/events");

    expect(text).toContain("Jamie");
    // html-to-text (used by render's plainText mode) uppercases heading
    // text as its plain-text convention for emphasis, so match
    // case-insensitively here rather than asserting exact casing.
    expect(text.toLowerCase()).toContain("open mic night");
    expect(text).toContain("Friday, January 1, 2027 at 7:00 PM");
  });
});

describe("RsvpConfirmation join details", () => {
  it("includes the join link and instructions when given", async () => {
    const { html, text } = await renderEmail(
      <RsvpConfirmation
        userName="Jamie"
        eventTitle="Support Group"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
        onlineDetails={{
          url: "https://zoom.us/j/123",
          instructions: "Passcode: 4567",
        }}
      />,
    );

    expect(html).toContain('href="https://zoom.us/j/123"');
    expect(text).toContain("Passcode: 4567");
  });

  it("has no join section for an in-person event", async () => {
    const { text } = await renderEmail(
      <RsvpConfirmation
        userName="Jamie"
        eventTitle="Open Mic Night"
        dateStr="Friday, January 1, 2027 at 7:00 PM"
      />,
    );

    expect(text.toLowerCase()).not.toContain("join online");
  });
});
