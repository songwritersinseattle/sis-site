/**
 * Shared encode/decode contract for a column filter's value as a single
 * `?f_<columnId>=` URL param, used by `useUrlTableState` (encode, client
 * side) and a table's loader (decode, server side) so both sides agree on
 * one wire format without either needing to know which `ColumnFilterConfig`
 * type (see `columnFilterTypes.ts`) produced the value:
 *
 * - `string` (a "text"/"select" filter value) round-trips as-is.
 * - `string[]` (a "multiSelect" value) joins/splits on `,`.
 * - `{ from?: string; to?: string }` (a "dateRange" value) joins/splits on
 *   `..` — `from` and/or `to` may be empty.
 */
export function encodeColumnFilterValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(",");
  if (value && typeof value === "object") {
    const { from, to } = value as { from?: string; to?: string };
    return `${from ?? ""}..${to ?? ""}`;
  }
  return String(value);
}

/** Reads a column's raw filter param — the "text"/"select" shape. */
export function getColumnFilterParam(
  url: URL,
  columnId: string,
): string | undefined {
  return url.searchParams.get(`f_${columnId}`)?.trim() || undefined;
}

/** Reads a column's filter param as a comma-split list — the "multiSelect" shape. */
export function getColumnFilterListParam(
  url: URL,
  columnId: string,
): string[] | undefined {
  const raw = getColumnFilterParam(url, columnId);
  return raw ? raw.split(",").filter(Boolean) : undefined;
}

/** Reads a column's filter param as a `from..to` range — the "dateRange" shape. */
export function getColumnFilterRangeParam(
  url: URL,
  columnId: string,
): { from?: string; to?: string } | undefined {
  const raw = getColumnFilterParam(url, columnId);
  if (!raw) return undefined;
  const [from, to] = raw.split("..");
  return from || to
    ? { from: from || undefined, to: to || undefined }
    : undefined;
}
