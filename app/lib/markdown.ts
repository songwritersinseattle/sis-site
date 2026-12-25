import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";

const markdownIt = new MarkdownIt({ linkify: true });
// A single line break in chat-style content (e.g. Shift+Enter in the
// messages reply box) should show up as a visible line break, unlike
// long-form content (event descriptions, bios) where a source-formatting
// newline isn't meant to be visible — so this is a separate instance rather
// than a shared option that would change existing content's rendering.
const markdownItWithBreaks = new MarkdownIt({ linkify: true, breaks: true });

const sanitizeOptionsWithNewTabLinks: sanitizeHtml.IOptions = {
  allowedAttributes: {
    ...sanitizeHtml.defaults.allowedAttributes,
    a: [...sanitizeHtml.defaults.allowedAttributes.a, "rel"],
  },
  transformTags: {
    a: sanitizeHtml.simpleTransform("a", {
      target: "_blank",
      rel: "noopener noreferrer",
    }),
  },
};

export function renderMarkdown(
  content: string,
  options?: { breaks?: boolean; openLinksInNewTab?: boolean },
): string {
  const renderer = options?.breaks ? markdownItWithBreaks : markdownIt;
  const html = renderer.render(content);
  return options?.openLinksInNewTab
    ? sanitizeHtml(html, sanitizeOptionsWithNewTabLinks)
    : sanitizeHtml(html);
}
