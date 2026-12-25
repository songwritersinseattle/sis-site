import { diffLines } from "diff";

/** One line of a comparison: unchanged, only in the newer text, or only in the older. */
export type DiffLine = { kind: "same" | "added" | "removed"; text: string };

/** A run of unchanged lines left out of the comparison, to keep it short. */
export type DiffGap = { kind: "gap"; count: number };

export type DiffRow = DiffLine | DiffGap;

function splitLines(value: string): string[] {
  const lines = value.split("\n");
  // A change's text ends with the newline that ended its last line.
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** The lines of `after` against `before`, each marked as kept, added or removed. */
export function diffText(before: string, after: string): DiffLine[] {
  return diffLines(before, after).flatMap((change) =>
    splitLines(change.value).map((text) => ({
      kind: change.added ? "added" : change.removed ? "removed" : "same",
      text,
    })),
  ) as DiffLine[];
}

/**
 * Shortens a comparison to the changes and `context` unchanged lines around
 * each, replacing every longer run of unchanged lines with a gap that says how
 * many it hides. A post that changed in one place shouldn't print the rest.
 */
export function collapseUnchanged(lines: DiffLine[], context = 3): DiffRow[] {
  const keep = Array.from({ length: lines.length }, () => false);
  lines.forEach((line, i) => {
    if (line.kind === "same") return;
    const from = Math.max(0, i - context);
    const to = Math.min(lines.length - 1, i + context);
    for (let j = from; j <= to; j++) keep[j] = true;
  });

  const rows: DiffRow[] = [];
  let hidden = 0;
  lines.forEach((line, i) => {
    if (keep[i]) {
      if (hidden > 0) rows.push({ kind: "gap", count: hidden });
      hidden = 0;
      rows.push(line);
    } else {
      hidden++;
    }
  });
  if (hidden > 0) rows.push({ kind: "gap", count: hidden });
  return rows;
}

/** Whether a comparison has any change in it. */
export function hasChanges(lines: DiffLine[]): boolean {
  return lines.some((line) => line.kind !== "same");
}
