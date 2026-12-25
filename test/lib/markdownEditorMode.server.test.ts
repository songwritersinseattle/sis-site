import { describe, expect, it } from "vitest";
import { markdownEditorMode } from "~/lib/markdownEditorMode.server";

describe("markdownEditorMode", () => {
  it.each([
    ["an empty body", ""],
    ["only whitespace", "  \n\n"],
    ["headings, paragraphs and links", "## Hi\n\nSee [the FAQ](/faq).\n"],
    ["bold, italic, lists and a quote", "**b** and *i*\n\n- one\n- two\n\n> q"],
    ["an image", "![alt](/images/a.jpg)"],
  ])("opens %s in rich text", (_name, body) => {
    expect(markdownEditorMode(body)).toBe("wysiwyg");
  });

  it.each([
    ["a table", "| a | b |\n| - | - |\n| 1 | 2 |\n"],
    [
      "an iframe",
      '<iframe src="https://www.reverbnation.com/widget" width="100%"></iframe>',
    ],
    ["inline HTML", "Arrive early.<br /> Bring a capo."],
    ["bold nested in bold", "**a** and ****b****"],
    ["italic and bold nested the other way", "***a*** and **_b_**"],
  ])("opens %s in rich text, because the editor holds it", (_name, body) => {
    expect(markdownEditorMode(body)).toBe("wysiwyg");
  });

  it.each([
    [
      "bold that ends before the italic does",
      "**_**_BRONZE PARTNERSHIP :_**_**",
    ],
    [
      "a backslash in a bare link that rich text would drop",
      "See http://example.com/a\\_b for more",
    ],
    ["syntax the editor's parser doesn't know", "~~struck~~ and ==marked=="],
  ])("opens %s in source, because rich text would change it", (_name, body) => {
    expect(markdownEditorMode(body)).toBe("source");
  });

  it("ignores rewrites that render the same page", () => {
    // Written back as `*x*` and `**x**`, which look identical to visitors.
    expect(markdownEditorMode("_emphasis_ and __strong__")).toBe("wysiwyg");
  });
});
