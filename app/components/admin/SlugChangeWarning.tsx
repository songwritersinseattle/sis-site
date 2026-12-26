import type { ContentLinkers } from "~/lib/contentAdmin.server";
import { TextLink } from "~/components/ui/TextLink";

/**
 * Shown while a page's or post's slug is being edited: changing it breaks
 * every link to the old address, and this lists the ones on this site. It
 * warns and doesn't block, and leaves no redirect.
 *
 * `from` and `to` are the addresses as visitors type them ("/about"),
 * `followsRecord` says what still works after the change.
 */
export function SlugChangeWarning({
  from,
  to,
  linkers,
  followsRecord,
}: {
  from: string;
  to: string;
  linkers: ContentLinkers;
  followsRecord?: string;
}) {
  const linkingCount = linkers.pages.length + linkers.posts.length;
  return (
    <div
      role="alert"
      className="border-2 border-sis-red bg-white p-3 text-sm space-y-2"
    >
      <p>
        <strong>
          Changing the slug from {from} to {to} breaks every link to {from}
        </strong>
        : bookmarks, links from other sites, and search results.
        {followsRecord && ` ${followsRecord}`}
      </p>
      {linkingCount > 0 && (
        <>
          <p>
            These {linkingCount === 1 ? "link" : "links"} on this site would
            need updating:
          </p>
          <ul className="list-disc pl-5">
            {linkers.pages.map((page) => (
              <li key={`page-${page.id}`}>
                <TextLink to={`/admin/cms/pages/${page.id}`}>
                  {page.title}
                </TextLink>{" "}
                (page)
              </li>
            ))}
            {linkers.posts.map((post) => (
              <li key={`post-${post.id}`}>
                <TextLink to={`/admin/cms/posts/${post.id}`}>
                  {post.title}
                </TextLink>{" "}
                (post)
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
