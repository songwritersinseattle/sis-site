import { redirect } from "react-router";
import { readDbContext } from "~/lib/db-context";
import { getPublishedPostDate } from "~/lib/posts.server";
import { Route } from "./+types/legacy-post-redirect";

// Recovers old WordPress date-prefixed permalinks (e.g. /2012/01/podcast-charlie)
// that are still floating around in bookmarks, backlinks, and search results.
// The new site serves posts at /posts/:slug with no date prefix.
export async function loader({ params, context }: Route.LoaderArgs) {
  const { year, month, slug } = params;

  if (!/^\d{4}$/.test(year!) || !/^\d{2}$/.test(month!)) {
    throw new Response("Not Found", { status: 404 });
  }

  const publishedAt = await getPublishedPostDate(
    context.get(readDbContext),
    slug!,
  );
  if (!publishedAt) {
    throw new Response("Not Found", { status: 404 });
  }

  // Require the post's publish date to match the URL's year/month so we
  // don't redirect a coincidental slug collision.
  const postYear = String(publishedAt.getUTCFullYear());
  const postMonth = String(publishedAt.getUTCMonth() + 1).padStart(2, "0");
  if (postYear !== year || postMonth !== month) {
    throw new Response("Not Found", { status: 404 });
  }

  return redirect(`/posts/${slug}`, 301);
}
