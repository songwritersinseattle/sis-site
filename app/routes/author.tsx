import PostExcerptList from "~/components/PostExcerptList";
import { readDbContext } from "~/lib/db-context";
import { listPostsByAuthorLogin } from "~/lib/posts.server";
import { Route } from "./+types/author";

export async function loader({ params, context }: Route.LoaderArgs) {
  const login = params.author!;
  const posts = await listPostsByAuthorLogin(context.get(readDbContext), login);

  if (posts.length === 0) {
    throw new Response("Not Found", { status: 404 });
  }

  // Every post under a login carries the same byline.
  return { author: posts[0].authorName ?? login, posts };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not Found – Songwriters in Seattle" }];
  return [
    {
      title: `Posts by ${loaderData.author} – Songwriters in Seattle`,
    },
  ];
}

export default function AuthorArchive({ loaderData }: Route.ComponentProps) {
  const { author, posts } = loaderData;

  return (
    <>
      <div className="prose prose-lg prose-sis-red prose-headings:font-serif mb-6">
        <h1>Posts by {author}</h1>
      </div>
      <PostExcerptList posts={posts} />
    </>
  );
}
