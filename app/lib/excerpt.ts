import { convert } from "html-to-text";
import MarkdownIt from "markdown-it";

// https://chenhuijing.com/blog/creating-excerpts-in-astro/
export function createExcerpt(body: string) {
  const parser = new MarkdownIt();
  const html = parser.render(body);
  const options = {
    wordwrap: null,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      { selector: "figure", format: "skip" },
    ],
  };
  const text = convert(html, options);
  const distilled = convert(text, options);
  return distilled;
}

export function truncateWords(text: string, limit: number) {
  const words = text.split(/ +/);
  const truncated = words.slice(0, limit).join(" ");
  if (words.length > limit) {
    return `${truncated}…`;
  } else {
    return truncated;
  }
}

export function createTruncatedExcerpt(
  body: string | null | undefined,
  limit: number = 30,
) {
  if (body == null) {
    return undefined;
  }

  return truncateWords(body, limit);
}
