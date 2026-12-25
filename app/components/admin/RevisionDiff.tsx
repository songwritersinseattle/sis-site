import clsx from "clsx";
import type { DiffRow } from "~/lib/revisionDiff";

/**
 * A comparison of two versions of a body, line by line: removed lines in
 * red, added in green, and a note where a long unchanged stretch is left out.
 * The marks are text as well as colour, for a screen reader and for anyone
 * who can't tell the colours apart.
 */
export function RevisionDiff({ rows }: { rows: DiffRow[] }) {
  return (
    <section
      aria-label="Changes to the body"
      className="border-2 border-black bg-white font-mono text-sm"
    >
      {rows.map((row, index) =>
        row.kind === "gap" ? (
          <div
            key={index}
            className="bg-gray-100 px-3 py-1 text-gray-600 italic"
          >
            {row.count === 1
              ? "1 unchanged line"
              : `${row.count} unchanged lines`}
          </div>
        ) : (
          <div
            key={index}
            className={clsx(
              "flex gap-2 px-3 py-0.5",
              row.kind === "added" && "bg-green-100",
              row.kind === "removed" && "bg-red-100",
            )}
          >
            <span aria-hidden className="select-none">
              {row.kind === "added" ? "+" : row.kind === "removed" ? "−" : " "}
            </span>
            {row.kind !== "same" && (
              <span className="sr-only">
                {row.kind === "added" ? "Added:" : "Removed:"}
              </span>
            )}
            <span className="whitespace-pre-wrap break-words min-w-0">
              {row.text || " "}
            </span>
          </div>
        ),
      )}
    </section>
  );
}
