import { canonicalInlineHtml } from "~/lib/canonicalInlineHtml";
import {
  markdownEditorParser,
  markdownEditorSerializer,
} from "~/lib/markdownEditorSchema";
import { renderTrustedMarkdown } from "~/lib/trustedMarkdown";

export type MarkdownEditorMode = "wysiwyg" | "source";

function renderedForComparison(markdown: string): string {
  return canonicalInlineHtml(
    renderTrustedMarkdown(markdown, { imageBaseUrl: "/" })
      .html.replace(/\s+/g, " ")
      .replace(/> </g, "><")
      .trim(),
  );
}

/**
 * Which mode the markdown editor should open `body` in.
 *
 * The rich-text mode holds CommonMark, pipe tables, and raw HTML as opaque
 * nodes it writes back as found (see `markdownEditorSchema`). It can't hold
 * everything: a body opens there only when parsing it into the editor's
 * document and writing it back renders exactly as the original; otherwise it
 * opens in source. That is a safety net for whatever the editor doesn't
 * understand (a `****x****` it would collapse, a backslash it would drop from
 * a bare URL, syntax the parser doesn't know), not a list of known cases.
 *
 * "Renders the same" means to a visitor: `_x_` written back as `*x*`, bold and
 * italic nested the other way round, or a link split around a bold word don't
 * count as changes (see `canonicalInlineHtml`).
 *
 * It runs the editor's own parser and serializer, so the answer is about what
 * the editor would really do.
 */
export function markdownEditorMode(body: string): MarkdownEditorMode {
  const trimmed = body.trim();
  if (!trimmed) return "wysiwyg";
  try {
    const doc = markdownEditorParser.parse(trimmed);
    if (!doc) return "source";
    const written = markdownEditorSerializer.serialize(doc).trim();
    return renderedForComparison(written) === renderedForComparison(trimmed)
      ? "wysiwyg"
      : "source";
  } catch {
    return "source";
  }
}
