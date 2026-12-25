import MarkdownIt from "markdown-it";
import {
  defaultMarkdownParser,
  defaultMarkdownSerializer,
  MarkdownParser,
  MarkdownSerializer,
  schema as baseSchema,
} from "prosemirror-markdown";
import { Schema, type Node as PMNode } from "prosemirror-model";
import { tableNodes } from "prosemirror-tables";

/**
 * What the rich-text mode of `MarkdownEditorField` can hold: CommonMark (what
 * `prosemirror-markdown` knows), plus pipe tables, plus raw HTML kept as
 * opaque nodes. The editor and `markdownEditorMode` (which decides whether a
 * body may open in it) both use this, so the answer is about what the editor
 * really does.
 *
 * Raw HTML is never edited here and never rendered as markup: an HTML block or
 * inline tag is a node holding its source text, shown as text, and written
 * back exactly as found. To change it, use the Markdown source mode.
 */

export type TableAlign = "left" | "center" | "right" | null;

function alignFromStyle(style: string | null | undefined): TableAlign {
  const match = /text-align:\s*(left|center|right)/.exec(style ?? "");
  return (match?.[1] as TableAlign | undefined) ?? null;
}

const tables = tableNodes({
  tableGroup: "block",
  // Markdown cells hold one line of inline text: no paragraphs and no hard
  // breaks (a line break would end the row).
  cellContent: "(text | image | html_inline)*",
  cellAttributes: {
    align: {
      default: null,
      getFromDOM: (dom) =>
        alignFromStyle(
          (dom as HTMLElement).style?.textAlign
            ? `text-align:${(dom as HTMLElement).style.textAlign}`
            : null,
        ),
      setDOMAttr: (value, attrs) => {
        if (value) attrs.style = `text-align:${value as string}`;
      },
    },
  },
});

export const markdownEditorSchema = new Schema({
  nodes: baseSchema.spec.nodes.append(tables).append({
    html_block: {
      group: "block",
      atom: true,
      selectable: true,
      attrs: { html: { default: "" } },
      toDOM: (node) => [
        "div",
        { class: "html-block", contenteditable: "false" },
        [
          "div",
          { class: "html-block-label" },
          "HTML (edit in Markdown source)",
        ],
        ["pre", node.attrs.html as string],
      ],
    },
    html_inline: {
      group: "inline",
      inline: true,
      atom: true,
      selectable: true,
      attrs: { html: { default: "" } },
      toDOM: (node) => [
        "code",
        { class: "html-inline", title: "HTML (edit in Markdown source)" },
        node.attrs.html as string,
      ],
    },
  }),
  marks: baseSchema.spec.marks,
});

const tokenizer = new MarkdownIt("commonmark", { html: true }).enable("table");

type Token = ReturnType<InstanceType<typeof MarkdownIt>["parse"]>[number];

function cellAttrs(token: Token) {
  return { align: alignFromStyle(token.attrGet("style") as string | null) };
}

export const markdownEditorParser = new MarkdownParser(
  markdownEditorSchema,
  tokenizer,
  {
    ...defaultMarkdownParser.tokens,
    table: { block: "table" },
    thead: { ignore: true },
    tbody: { ignore: true },
    tr: { block: "table_row" },
    th: { block: "table_header", getAttrs: cellAttrs },
    td: { block: "table_cell", getAttrs: cellAttrs },
    html_block: {
      node: "html_block",
      getAttrs: (token) => ({ html: token.content }),
    },
    html_inline: {
      node: "html_inline",
      getAttrs: (token) => ({ html: token.content }),
    },
  },
);

/**
 * One cell's inline content as a single line of markdown: the cell written as
 * a paragraph of its own, with the pipes that would end the cell escaped.
 */
function cellMarkdown(cell: PMNode): string {
  const paragraph = markdownEditorSchema.node("paragraph", null, cell.content);
  const doc = markdownEditorSchema.node("doc", null, [paragraph]);
  // eslint-disable-next-line no-use-before-define -- the serializer's table rule calls back into it
  return markdownEditorSerializer.serialize(doc).replace(/\|/g, "\\|");
}

const DELIMITERS: Record<string, string> = {
  left: ":---",
  center: ":---:",
  right: "---:",
};

export const markdownEditorSerializer = new MarkdownSerializer(
  {
    ...defaultMarkdownSerializer.nodes,
    table(state, node) {
      const lines: string[] = [];
      let delimiter = "";
      node.forEach((row, _offset, rowIndex) => {
        const cells: string[] = [];
        row.forEach((cell) => cells.push(cellMarkdown(cell)));
        lines.push(`| ${cells.join(" | ")} |`);
        if (rowIndex === 0) {
          const dashes: string[] = [];
          row.forEach((cell) =>
            dashes.push(DELIMITERS[cell.attrs.align as string] ?? "---"),
          );
          delimiter = `| ${dashes.join(" | ")} |`;
        }
      });
      lines.splice(1, 0, delimiter);
      state.text(lines.join("\n"), false);
      state.closeBlock(node);
    },
    html_block(state, node) {
      state.text((node.attrs.html as string).replace(/\n+$/, ""), false);
      state.closeBlock(node);
    },
    html_inline(state, node) {
      state.write(node.attrs.html as string);
    },
  },
  defaultMarkdownSerializer.marks,
);

export function parseMarkdownForEditor(markdown: string): PMNode | null {
  return markdownEditorParser.parse(markdown);
}
