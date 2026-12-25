import { describe, it, expect } from "vitest";
import { renderMarkdown } from "~/lib/markdown";

describe("renderMarkdown", () => {
  it("renders basic Markdown formatting", () => {
    expect(renderMarkdown("Hello **world**")).toBe(
      "<p>Hello <strong>world</strong></p>\n",
    );
  });

  it("renders links", () => {
    expect(
      renderMarkdown("[Songwriters in Seattle](https://example.com)"),
    ).toBe('<p><a href="https://example.com">Songwriters in Seattle</a></p>\n');
  });

  it("renders lists", () => {
    expect(renderMarkdown("- one\n- two")).toBe(
      "<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n",
    );
  });

  it("strips script tags", () => {
    const html = renderMarkdown('<script>alert("xss")</script>Hello');
    expect(html).not.toContain("<script>");
    expect(html).toContain("Hello");
  });

  it("refuses to render javascript: links as anchors", () => {
    const html = renderMarkdown("[click me](javascript:alert(1))");
    expect(html).not.toContain("<a ");
  });

  it("escapes raw HTML instead of rendering it", () => {
    const html = renderMarkdown('<img src="x" onerror="alert(1)">');
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("collapses a single line break by default", () => {
    expect(renderMarkdown("one\ntwo")).toBe("<p>one\ntwo</p>\n");
  });

  it("renders a single line break as <br> when breaks is set", () => {
    expect(renderMarkdown("one\ntwo", { breaks: true })).toBe(
      "<p>one<br />\ntwo</p>\n",
    );
  });

  it("doesn't add target/rel to links by default", () => {
    const html = renderMarkdown("[link](https://example.com)");
    expect(html).not.toContain("target=");
    expect(html).not.toContain("rel=");
  });

  it("opens links in a new tab when openLinksInNewTab is set", () => {
    expect(
      renderMarkdown("[link](https://example.com)", {
        openLinksInNewTab: true,
      }),
    ).toBe(
      '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a></p>\n',
    );
  });
});
