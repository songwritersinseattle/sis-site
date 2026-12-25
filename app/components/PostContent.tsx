import PostByline from "~/components/PostByline";

export type PostContentProps = {
  post: {
    title: string;
    /** Null for a draft, as the admin's preview shows one. */
    publishedAt: Date | null;
    authorName: string | null;
    authorLogin: string | null;
    /** Sanitized HTML, safe to inject as-is. */
    html: string;
  };
};

/**
 * A post as visitors read it: shared by the public post route and the admin's
 * preview, so what an editor sees is what gets published.
 */
export function PostContent({ post }: PostContentProps) {
  return (
    <article className="prose prose-lg prose-sis-red prose-headings:font-serif max-w-none">
      <h1>{post.title}</h1>
      <PostByline
        publishedAt={post.publishedAt}
        authorName={post.authorName}
        authorLogin={post.authorLogin}
      />
      <div dangerouslySetInnerHTML={{ __html: post.html }} />
    </article>
  );
}
