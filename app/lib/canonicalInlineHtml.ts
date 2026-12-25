import { Parser } from "htmlparser2";

const MARK_TAGS: Record<string, string> = {
  strong: "strong",
  b: "strong",
  em: "em",
  i: "em",
  code: "code",
  s: "s",
  del: "s",
  a: "a",
};

/**
 * HTML reduced to what a visitor sees, for asking whether two renderings of a
 * page are the same page. Text is cut into runs by which marks apply to it
 * (bold, italic, code, strikethrough, and which link), so `<em><strong>x`
 * and `<strong><em>x`, `<strong><strong>x`, and a link split around a bold
 * word all come out alike. Everything else (block tags, images, attributes)
 * is kept as written, in order.
 */
export function canonicalInlineHtml(html: string): string {
  const out: string[] = [];
  const open: { tag: string; mark: string }[] = [];
  let run = "";
  let runMarks = "";

  const flush = () => {
    if (run) out.push(`[${runMarks}]${run}`);
    run = "";
  };

  const currentMarks = () => {
    const marks = new Set<string>();
    for (const { mark } of open) marks.add(mark);
    return [...marks].sort().join("|");
  };

  const parser = new Parser(
    {
      onopentag(name, attrs) {
        const mark = MARK_TAGS[name];
        if (mark) {
          open.push({
            tag: name,
            mark: name === "a" ? `a:${attrs.href ?? ""}` : mark,
          });
          return;
        }
        flush();
        const attributes = Object.entries(attrs)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, value]) => ` ${key}="${value}"`)
          .join("");
        out.push(`<${name}${attributes}>`);
      },
      onclosetag(name) {
        if (MARK_TAGS[name]) {
          const index = open.map((entry) => entry.tag).lastIndexOf(name);
          if (index !== -1) open.splice(index, 1);
          return;
        }
        flush();
        out.push(`</${name}>`);
      },
      ontext(text) {
        const marks = currentMarks();
        if (marks !== runMarks) {
          flush();
          runMarks = marks;
        }
        run += text;
      },
    },
    { decodeEntities: true },
  );
  parser.write(html);
  parser.end();
  flush();
  return out.join("");
}
