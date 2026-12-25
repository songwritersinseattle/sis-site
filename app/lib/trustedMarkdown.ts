import { decodeHTML } from "entities";
import { convert } from "html-to-text";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import { truncateWords } from "~/lib/excerpt";
import { absoluteImagePath } from "~/lib/imagePaths";

/**
 * The renderer for pages and posts, which editors write.
 *
 * It is not `renderMarkdown` (app/lib/markdown.ts), which renders content any
 * member can submit (bios, comments, event descriptions) and so strips
 * images, iframes and styling. Here raw HTML in the markdown is allowed
 * through, because a page needs images, embeds and the odd table, but it
 * still goes through a sanitizer: an editor's account is a way in too, and a
 * pasted snippet shouldn't be able to run script on every visitor. What
 * survives is the allowlist below. Don't widen it without a reason.
 */

export type Heading = { id: string; text: string; depth: number };

export type TrustedMarkdown = {
  html: string;
  /** h2–h6, in document order, each with the `id` rendered on it. */
  headings: Heading[];
};

/**
 * Hosts an `<iframe>` may point at. Anything else loses its `src`, and an
 * iframe without a `src` is removed. Add a host when a page needs a new kind
 * of embed, not before.
 */
export const IFRAME_HOSTNAMES = [
  "www.youtube.com",
  "www.youtube-nocookie.com",
  "player.vimeo.com",
  "www.reverbnation.com",
  "bandcamp.com",
  "w.soundcloud.com",
  "open.spotify.com",
];

const markdownIt = new MarkdownIt({ html: true, linkify: true });

/** An embed is only allowed over https, whatever the legacy markup says. */
const upgradeToHttps = (src: string) =>
  src.replace(/^(?:http:)?\/\//, "https://");

function sanitizeOptions(imageBaseUrl: string | undefined) {
  const options: sanitizeHtml.IOptions = {
    allowedTags: [
      ...sanitizeHtml.defaults.allowedTags,
      "img",
      "iframe",
      "details",
      "summary",
      "figure",
      "figcaption",
    ],
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      // `id` is left out on purpose: headings get theirs from us, and an
      // author-chosen id could shadow a global (DOM clobbering).
      "*": ["class"],
      a: ["href", "name", "target", "rel", "title"],
      img: ["src", "srcset", "alt", "title", "width", "height", "loading"],
      iframe: [
        "src",
        "width",
        "height",
        "title",
        "frameborder",
        "scrolling",
        "allow",
        "allowfullscreen",
        "loading",
        "referrerpolicy",
        "style",
      ],
    },
    // The legacy ReverbNation widget sizes itself with an inline style.
    allowedStyles: {
      iframe: {
        width: [/^[\d.]+(?:px|%)$/],
        "min-width": [/^[\d.]+(?:px|%)$/],
        "max-width": [/^[\d.]+(?:px|%)$/],
        height: [/^[\d.]+(?:px|%)$/],
      },
    },
    // No `data:` or `javascript:` anywhere; `mailto:` and `tel:` stay for
    // contact links.
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedIframeHostnames: IFRAME_HOSTNAMES,
    allowIframeRelativeUrls: false,
    transformTags: {
      iframe: (tagName, attribs) => ({
        tagName,
        attribs: attribs.src
          ? { ...attribs, src: upgradeToHttps(attribs.src) }
          : attribs,
      }),
      a: (tagName, attribs) => ({
        tagName,
        attribs:
          attribs.target === "_blank"
            ? { ...attribs, rel: "noopener noreferrer" }
            : attribs,
      }),
      img: (tagName, attribs) => ({
        tagName,
        attribs:
          imageBaseUrl !== undefined && attribs.src
            ? { ...attribs, src: absoluteImagePath(attribs.src, imageBaseUrl) }
            : attribs,
      }),
    },
    // A disallowed host leaves a src-less iframe behind; take it out.
    exclusiveFilter: (frame) => frame.tag === "iframe" && !frame.attribs.src,
  };
  return options;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const HEADING = /<h([2-6])>([\s\S]*?)<\/h\1>/g;

/**
 * Gives each h2–h6 an `id` (for anchor links) and collects them for a table
 * of contents. Runs on sanitized output, where headings carry no attributes
 * and tags are well-formed, so the match is safe, and the ids it writes are
 * made only of `a-z`, `0-9` and `-`.
 */
function identifyHeadings(html: string): TrustedMarkdown {
  const headings: Heading[] = [];
  const slugCounts = new Map<string, number>();

  const withIds = html.replace(
    HEADING,
    (whole, level: string, inner: string) => {
      const text = decodeHTML(inner.replace(/<[^>]+>/g, "")).trim();
      const baseSlug = slugify(text);
      if (!baseSlug) return whole;

      const count = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, count + 1);
      const id = count > 0 ? `${baseSlug}-${count}` : baseSlug;

      headings.push({ id, text, depth: Number(level) });
      return `<h${level} id="${id}">${inner}</h${level}>`;
    },
  );

  return { html: withIds, headings };
}

/**
 * Renders editor-written markdown (with raw HTML allowed) to sanitized HTML.
 *
 * - `imageBaseUrl`: where relative image paths are served from, e.g.
 *   `/posts/`. Omit it to leave image paths alone.
 */
export function renderTrustedMarkdown(
  content: string,
  options: { imageBaseUrl?: string } = {},
): TrustedMarkdown {
  const html = sanitizeHtml(
    markdownIt.render(content),
    sanitizeOptions(options.imageBaseUrl),
  );
  return identifyHeadings(html);
}

/**
 * Plain text for a page's description or a post card: the content rendered,
 * stripped of markup, images and embeds, and cut at a word boundary.
 */
export function createTrustedExcerpt(content: string, words = 30): string {
  const { html } = renderTrustedMarkdown(content);
  const text = convert(html, {
    wordwrap: null,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      { selector: "figure", format: "skip" },
      { selector: "iframe", format: "skip" },
      // html-to-text shouts headings by default.
      ...["h1", "h2", "h3", "h4", "h5", "h6"].map((selector) => ({
        selector,
        options: { uppercase: false },
      })),
    ],
  });
  return truncateWords(text.replace(/\s+/g, " ").trim(), words);
}
