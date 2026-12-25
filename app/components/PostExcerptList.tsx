import { Link } from "react-router";
import PostByline from "~/components/PostByline";
import type { PostSummary } from "~/lib/posts.server";

interface Props {
  posts: PostSummary[];
}

export default function PostExcerptList({ posts }: Props) {
  return (
    <div className="space-y-8">
      {posts.map((post) => (
        <article key={post.slug} className="border-b border-gray-300 pb-6">
          <h2 className="text-2xl font-serif font-bold mb-2">
            <Link
              to={`/posts/${post.slug}`}
              className="text-sis-red hover:underline"
            >
              {post.title}
            </Link>
          </h2>
          <PostByline
            publishedAt={post.publishedAt}
            authorName={post.authorName}
            authorLogin={post.authorLogin}
            className="text-sm text-gray-600 mb-3"
          />
          <p className="text-gray-700">{post.excerpt}</p>
          <Link
            to={`/posts/${post.slug}`}
            className="inline-block mt-2 text-sis-red hover:underline text-sm font-medium"
          >
            Read more →
          </Link>
        </article>
      ))}
    </div>
  );
}
