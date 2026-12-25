import { describe, expect, it } from "vitest";
import { collapseUnchanged, diffText, hasChanges } from "~/lib/revisionDiff";

describe("diffText", () => {
  it("marks lines as kept, added or removed", () => {
    expect(diffText("a\nb\nc\n", "a\nB\nc\nd\n")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "B" },
      { kind: "same", text: "c" },
      { kind: "added", text: "d" },
    ]);
  });

  it("handles text without a final newline", () => {
    expect(diffText("a\nb", "a\nc")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "c" },
    ]);
  });

  it("keeps blank lines", () => {
    expect(diffText("a\n\nb\n", "a\n\nb\n\nc\n")).toEqual([
      { kind: "same", text: "a" },
      { kind: "same", text: "" },
      { kind: "same", text: "b" },
      { kind: "added", text: "" },
      { kind: "added", text: "c" },
    ]);
  });

  it("is all added against nothing, and all removed to nothing", () => {
    expect(diffText("", "a\nb\n")).toEqual([
      { kind: "added", text: "a" },
      { kind: "added", text: "b" },
    ]);
    expect(diffText("a\n", "")).toEqual([{ kind: "removed", text: "a" }]);
    expect(diffText("", "")).toEqual([]);
  });
});

describe("hasChanges", () => {
  it("is false for identical text and true otherwise", () => {
    expect(hasChanges(diffText("a\nb", "a\nb"))).toBe(false);
    expect(hasChanges(diffText("a\nb", "a\nc"))).toBe(true);
  });
});

describe("collapseUnchanged", () => {
  const lines = (n: number, changeAt: number[]) =>
    Array.from({ length: n }, (_, i) => ({
      kind: changeAt.includes(i) ? ("added" as const) : ("same" as const),
      text: `line ${i}`,
    }));

  it("keeps the changes and three lines around them, hiding the rest", () => {
    const rows = collapseUnchanged(lines(20, [10]));

    expect(
      rows.map((r) => (r.kind === "gap" ? `gap ${r.count}` : r.text)),
    ).toEqual([
      "gap 7",
      "line 7",
      "line 8",
      "line 9",
      "line 10",
      "line 11",
      "line 12",
      "line 13",
      "gap 6",
    ]);
  });

  it("joins changes that are close together, and shows a short text whole", () => {
    expect(
      collapseUnchanged(lines(12, [2, 8])).some((r) => r.kind === "gap"),
    ).toBe(false);
    expect(collapseUnchanged(lines(5, [])).map((r) => r.kind)).toEqual(["gap"]);
    expect(collapseUnchanged([])).toEqual([]);
  });
});
