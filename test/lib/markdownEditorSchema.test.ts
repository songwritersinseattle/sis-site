import { readFileSync } from "node:fs";
import { EditorState } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import {
  markdownEditorParser,
  markdownEditorSerializer,
} from "~/lib/markdownEditorSchema";
import { markdownEditorMode } from "~/lib/markdownEditorMode.server";
import { renderTrustedMarkdown } from "~/lib/trustedMarkdown";

function roundTrip(markdown: string): string {
  const doc = markdownEditorParser.parse(markdown.trim());
  if (!doc) throw new Error("no document");
  doc.check();
  return markdownEditorSerializer.serialize(doc).trim();
}

/** The body after typing `insert` before the first text that has `before` in it. */
function typeInto(markdown: string, insert: string, before?: string): string {
  const doc = markdownEditorParser.parse(markdown.trim())!;
  let at = -1;
  doc.descendants((node, pos) => {
    if (at < 0 && node.isText && (!before || node.text === before)) at = pos;
  });
  if (at < 0) throw new Error("no text to type into");
  const state = EditorState.create({ doc });
  return markdownEditorSerializer
    .serialize(state.tr.insertText(insert, at).doc)
    .trim();
}

const fixture = (name: string) =>
  readFileSync(`test/fixtures/markdown-editor/${name}.md`, "utf8");

describe("tables", () => {
  const table =
    "| Month | Goals |\n| --- | --- |\n| July | Launch |\n| August | Tickets |";

  it("parse into rows and cells, the first row as headers", () => {
    const doc = markdownEditorParser.parse(table)!;
    const rows = doc.firstChild!;

    expect(rows.type.name).toBe("table");
    expect(rows.childCount).toBe(3);
    expect(rows.child(0).child(0).type.name).toBe("table_header");
    expect(rows.child(1).child(0).type.name).toBe("table_cell");
    expect(rows.child(1).child(1).textContent).toBe("Launch");
  });

  it("are written back as the same pipe table", () => {
    expect(roundTrip(table)).toBe(table);
  });

  it("keep column alignment", () => {
    const aligned =
      "| a | b | c | d |\n| :--- | :---: | ---: | --- |\n| 1 | 2 | 3 | 4 |";

    const doc = markdownEditorParser.parse(aligned)!;
    const aligns: unknown[] = [];
    doc.firstChild!.child(0).forEach((cell) => aligns.push(cell.attrs.align));

    expect(aligns).toEqual(["left", "center", "right", null]);
    expect(roundTrip(aligned)).toBe(aligned);
  });

  it("keep marks, links and images in cells", () => {
    const rich =
      "| **Event** | Where |\n| --- | --- |\n| *Open mic* | [Venue](https://example.com/v) |\n| ![alt](/images/a.jpg) | x |";

    expect(roundTrip(rich)).toBe(rich);
  });

  it("keep a pipe inside a cell, and an empty cell", () => {
    const odd = "| a \\| b | c |\n| --- | --- |\n|  | d |";

    const doc = markdownEditorParser.parse(odd)!;
    expect(doc.firstChild!.child(0).child(0).textContent).toBe("a | b");
    expect(roundTrip(odd)).toBe(odd);
  });

  it("sit between other blocks, and in a list", () => {
    const around = "Before\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nAfter";
    const inList = "- item\n\n  | a | b |\n  | --- | --- |\n  | 1 | 2 |";

    expect(roundTrip(around)).toBe(around);
    expect(
      renderTrustedMarkdown(roundTrip(inList), { imageBaseUrl: "/" }).html,
    ).toBe(renderTrustedMarkdown(inList, { imageBaseUrl: "/" }).html);
  });

  it("let a cell be edited without touching the rest", () => {
    expect(typeInto(table, "Early ", "July")).toBe(
      "| Month | Goals |\n| --- | --- |\n| Early July | Launch |\n| August | Tickets |",
    );
  });
});

describe("raw HTML", () => {
  it("is kept as an opaque block, written back exactly", () => {
    const html =
      '<iframe src="https://www.reverbnation.com/widget?a[b]=1&amp;c=2" width="100%" height="200"></iframe>';
    const body = `Listen:\n\n${html}\n\nMore words.`;

    const doc = markdownEditorParser.parse(body)!;
    const block = doc.child(1);

    expect(block.type.name).toBe("html_block");
    expect(block.attrs.html.trim()).toBe(html);
    expect(roundTrip(body)).toBe(body);
  });

  it("keeps a multi-line block with blank lines in it", () => {
    const body = "<!--\nfirst\n\nsecond\n-->\n\nText.";

    expect(roundTrip(body)).toBe(body);
  });

  it("keeps inline tags between editable text", () => {
    const body = "Arrive early.<br /> Bring a <em>capo</em>.";

    const doc = markdownEditorParser.parse(body)!;
    const kinds: string[] = [];
    doc.firstChild!.forEach((child) => kinds.push(child.type.name));

    expect(kinds).toContain("html_inline");
    expect(roundTrip(body)).toBe(body);
  });
});

describe("real imported bodies", () => {
  it("the music page's iframe survives, and the page opens in rich text", () => {
    const body = fixture("music");

    expect(markdownEditorMode(body)).toBe("wysiwyg");
    expect(roundTrip(body)).toContain(
      body.slice(body.indexOf("<iframe"), body.indexOf("</iframe>") + 9),
    );
  });

  it.each(["nwme-meeting-notes", "nwme-buy-tickets", "mystery-matchup"])(
    "%s keeps its table",
    (slug) => {
      const body = fixture(slug);
      const tableOf = (markdown: string) =>
        /<table>[\s\S]*<\/table>/.exec(
          renderTrustedMarkdown(markdown, { imageBaseUrl: "/" }).html,
        )?.[0];

      expect(markdownEditorMode(body)).toBe("wysiwyg");
      expect(tableOf(body)).toBeDefined();
      expect(tableOf(roundTrip(body))).toBe(tableOf(body));
    },
  );

  it.each([
    ["bandcamp-review", "<!----more---->"],
    ["mooncakes", "<iframe"],
  ])("%s keeps its embedded HTML", (slug, snippet) => {
    const body = fixture(slug);

    expect(body).toContain(snippet);
    expect(markdownEditorMode(body)).toBe("wysiwyg");
    expect(roundTrip(body)).toContain(snippet);
  });

  it("emphasis nested a different way is not a change", () => {
    expect(markdownEditorMode(fixture("recreading"))).toBe("wysiwyg");
  });

  it.each([
    ["nwme-partners", "bold that ends before the italic does"],
    ["id-690", "a backslash in a bare link the editor would drop"],
  ])("%s still opens in source: %s", (slug) => {
    expect(markdownEditorMode(fixture(slug))).toBe("source");
  });
});

describe("editing a body that holds a table and HTML", () => {
  it.each(["music", "nwme-meeting-notes", "bandcamp-review"])(
    "%s comes back unchanged apart from the edit",
    (slug) => {
      const body = fixture(slug);

      const edited = typeInto(body, "EDIT ");

      expect(edited).toContain("EDIT ");
      expect(edited.replace("EDIT ", "")).toBe(roundTrip(body));
    },
  );
});
