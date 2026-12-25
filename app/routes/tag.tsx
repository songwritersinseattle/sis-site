import PostExcerptList from "~/components/PostExcerptList";
import { readDbContext } from "~/lib/db-context";
import { listPostsByTerm } from "~/lib/posts.server";
import { Route } from "./+types/tag";

export async function loader({ params, context }: Route.LoaderArgs) {
  const result = await listPostsByTerm(
    context.get(readDbContext),
    "tag",
    params.tag!,
  );

  if (!result) {
    throw new Response("Not Found", { status: 404 });
  }

  return { tag: result.name, posts: result.posts };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not Found – Songwriters in Seattle" }];
  return [
    { title: `Posts tagged "${loaderData.tag}" – Songwriters in Seattle` },
  ];
}

export default function TagArchive({ loaderData }: Route.ComponentProps) {
  const { tag, posts } = loaderData;

  return (
    <>
      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h1>Posts tagged &ldquo;{tag}&rdquo;</h1>
      </div>
      <PostExcerptList posts={posts} />
    </>
  );
}
