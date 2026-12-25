import { describe, it, expect } from "vitest";
import { buildFacebookCrossPost } from "~/lib/events/facebookCrossPost";
import { renderMarkdown } from "~/lib/markdown";

describe("buildFacebookCrossPost", () => {
  it("appends the RSVP notice to the title", () => {
    const result = buildFacebookCrossPost({
      title: "Open Mic Night",
      description: "Come sing!",
      eventUrl: "https://www.songwritersinseattle.com/events/123",
    });

    expect(result.title).toBe("Open Mic Night [RSVP on our web site]");
  });

  it("puts the RSVP notice, link, and a horizontal rule before the event description", () => {
    const result = buildFacebookCrossPost({
      title: "Open Mic Night",
      description: "Come sing!",
      eventUrl: "https://www.songwritersinseattle.com/events/123",
    });

    expect(result.description).toBe(
      "**RSVP on our website — clicking Going/Interested here doesn't register you:**\n" +
        "\n" +
        "https://www.songwritersinseattle.com/events/123\n" +
        "\n" +
        "---\n" +
        "\n" +
        "Come sing!",
    );
  });

  it("omits the trailing blank section when there's no description", () => {
    const result = buildFacebookCrossPost({
      title: "Open Mic Night",
      description: null,
      eventUrl: "https://www.songwritersinseattle.com/events/123",
    });

    expect(result.description).toBe(
      "**RSVP on our website — clicking Going/Interested here doesn't register you:**\n" +
        "\n" +
        "https://www.songwritersinseattle.com/events/123",
    );
  });

  it("renders as separate paragraphs with a horizontal rule, not a soft-break run-on line", () => {
    const result = buildFacebookCrossPost({
      title: "Open Mic Night",
      description: "Come sing!",
      eventUrl: "https://www.songwritersinseattle.com/events/123",
    });

    expect(renderMarkdown(result.description)).toBe(
      "<p><strong>RSVP on our website — clicking Going/Interested here doesn't register you:</strong></p>\n" +
        '<p><a href="https://www.songwritersinseattle.com/events/123">https://www.songwritersinseattle.com/events/123</a></p>\n' +
        "<hr />\n" +
        "<p>Come sing!</p>\n",
    );
  });
});
