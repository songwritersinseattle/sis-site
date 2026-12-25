import { describe, it, expect } from "vitest";
import { buildMeetupCrossPost } from "~/lib/events/meetupCrossPost";
import { renderMarkdown } from "~/lib/markdown";

describe("buildMeetupCrossPost", () => {
  it("appends the RSVP notice to the title", () => {
    const result = buildMeetupCrossPost({
      title: "Open Mic Night",
      description: "Come sing!",
      eventUrl: "https://www.songwritersinseattle.com/events/123",
    });

    expect(result.title).toBe("Open Mic Night [RSVP on our web site]");
  });

  it("puts the RSVP notice, link, and a horizontal rule before the event description", () => {
    const result = buildMeetupCrossPost({
      title: "Open Mic Night",
      description: "Come sing!",
      eventUrl: "https://www.songwritersinseattle.com/events/123",
    });

    expect(result.description).toBe(
      "**RSVP on our website — this Meetup listing is for discovery only:**\n" +
        "\n" +
        "https://www.songwritersinseattle.com/events/123\n" +
        "\n" +
        "---\n" +
        "\n" +
        "Come sing!",
    );
  });

  it("omits the trailing blank section when there's no description", () => {
    const result = buildMeetupCrossPost({
      title: "Open Mic Night",
      description: null,
      eventUrl: "https://www.songwritersinseattle.com/events/123",
    });

    expect(result.description).toBe(
      "**RSVP on our website — this Meetup listing is for discovery only:**\n" +
        "\n" +
        "https://www.songwritersinseattle.com/events/123",
    );
  });

  it("renders as separate paragraphs with a horizontal rule, not a soft-break run-on line", () => {
    // A regression check for the blank lines above: markdown-it treats a
    // lone "\n" as a soft break (a literal newline in the HTML output,
    // which browsers collapse to a space), not a <br> — so the notice,
    // link, and "---" must each sit in their own blank-line-delimited block
    // to render as a heading, a link, and a rule instead of one run-on line.
    const result = buildMeetupCrossPost({
      title: "Open Mic Night",
      description: "Come sing!",
      eventUrl: "https://www.songwritersinseattle.com/events/123",
    });

    expect(renderMarkdown(result.description)).toBe(
      "<p><strong>RSVP on our website — this Meetup listing is for discovery only:</strong></p>\n" +
        '<p><a href="https://www.songwritersinseattle.com/events/123">https://www.songwritersinseattle.com/events/123</a></p>\n' +
        "<hr />\n" +
        "<p>Come sing!</p>\n",
    );
  });
});
