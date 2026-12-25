/**
 * Page math for a server-paginated list: reads `?page=` (1-based) and clamps
 * it into range, so a stale or hand-edited URL lands on a real page instead
 * of an empty one.
 */
export function paginate({
  total,
  pageSize,
  requestedPage,
}: {
  total: number;
  pageSize: number;
  requestedPage: string | null;
}): { page: number; pageCount: number; offset: number } {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const parsed = Number(requestedPage);
  const page = Number.isInteger(parsed)
    ? Math.min(Math.max(parsed, 1), pageCount)
    : 1;
  return { page, pageCount, offset: (page - 1) * pageSize };
}
