import { Link } from "react-router";
import PostExcerptList from "~/components/PostExcerptList";
import { readDbContext } from "~/lib/db-context";
import {
  POSTS_PER_PAGE,
  countPublishedPosts,
  listPublishedPosts,
} from "~/lib/posts.server";
import { Route } from "./+types/list";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const page = Number(params.page);
  const totalPages = Math.ceil(
    (await countPublishedPosts(db)) / POSTS_PER_PAGE,
  );

  if (!Number.isInteger(page) || page < 1 || page > Math.max(totalPages, 1)) {
    throw new Response("Not Found", { status: 404 });
  }

  const posts = await listPublishedPosts(db, {
    limit: POSTS_PER_PAGE,
    offset: (page - 1) * POSTS_PER_PAGE,
  });

  return {
    posts,
    currentPage: page,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  const pageTitle = loaderData
    ? `Posts - Page ${loaderData.currentPage} – Songwriters in Seattle`
    : "Posts – Songwriters in Seattle";

  return [{ title: pageTitle }];
}

export default function PostsList({ loaderData }: Route.ComponentProps) {
  const { posts, currentPage, totalPages, hasNext, hasPrev } = loaderData;

  return (
    <>
      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h1>Blog Posts</h1>
      </div>

      <PostExcerptList posts={posts} />

      <div className="flex justify-between items-center mt-10">
        <div>
          {hasPrev && (
            <Link
              to={`/posts/page/${currentPage - 1}`}
              className="px-4 py-2 bg-sis-red text-white rounded hover:bg-opacity-90"
            >
              ← Previous
            </Link>
          )}
        </div>
        <div className="text-center">
          Page {currentPage} of {totalPages}
        </div>
        <div>
          {hasNext && (
            <Link
              to={`/posts/page/${currentPage + 1}`}
              className="px-4 py-2 bg-sis-red text-white rounded hover:bg-opacity-90"
            >
              Next →
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
