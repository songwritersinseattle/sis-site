import PostExcerptList from "~/components/PostExcerptList";
import { readDbContext } from "~/lib/db-context";
import { listPostsByTerm } from "~/lib/posts.server";
import { Route } from "./+types/category";

export async function loader({ params, context }: Route.LoaderArgs) {
  const result = await listPostsByTerm(
    context.get(readDbContext),
    "category",
    params.category!,
  );

  if (!result) {
    throw new Response("Not Found", { status: 404 });
  }

  return { category: result.name, posts: result.posts };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not Found – Songwriters in Seattle" }];
  return [
    {
      title: `Posts in "${loaderData.category}" – Songwriters in Seattle`,
    },
  ];
}

export default function CategoryArchive({ loaderData }: Route.ComponentProps) {
  const { category, posts } = loaderData;

  return (
    <>
      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h1>Posts in &ldquo;{category}&rdquo;</h1>
      </div>
      <PostExcerptList posts={posts} />
    </>
  );
}
