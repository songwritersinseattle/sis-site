import { TextLink } from "~/components/ui/TextLink";

/**
 * "← Newer / Older →" paging for a most-recent-first list. Renders nothing
 * for a single page. `hrefFor` builds each page's URL so the caller decides
 * which other params (a filter, say) to keep.
 */
export function Pagination({
  page,
  pageCount,
  hrefFor,
}: {
  page: number;
  pageCount: number;
  hrefFor: (page: number) => string;
}) {
  if (pageCount <= 1) return null;

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between">
      {page > 1 ? (
        <TextLink to={hrefFor(page - 1)}>← Newer</TextLink>
      ) : (
        <span />
      )}
      <span className="text-sm text-gray-500">
        Page {page} of {pageCount}
      </span>
      {page < pageCount ? (
        <TextLink to={hrefFor(page + 1)}>Older →</TextLink>
      ) : (
        <span />
      )}
    </nav>
  );
}
