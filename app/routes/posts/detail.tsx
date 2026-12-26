import { AdminTitleBox } from "~/components/AdminTitleBox";
import { PostContent } from "~/components/PostContent";
import { readDbContext } from "~/lib/db-context";
import { pageMeta } from "~/lib/pageMeta";
import { getPublishedPost } from "~/lib/posts.server";
import { Route } from "./+types/detail";

export async function loader({ params, context }: Route.LoaderArgs) {
  const post = await getPublishedPost(context.get(readDbContext), params.id!);

  if (!post) {
    throw new Response("Not Found", { status: 404 });
  }

  return { post };
}

export function meta({ loaderData, location }: Route.MetaArgs) {
  if (!loaderData?.post) {
    return [{ title: "Post Not Found" }];
  }

  const { title, description, authorName } = loaderData.post;

  return pageMeta(
    { title, path: location.pathname },
    { name: "description", content: description },
    { property: "og:type", content: "article" },
    { property: "og:description", content: description },
    ...(authorName
      ? [
          { name: "author", content: authorName },
          { property: "article:author", content: authorName },
        ]
      : []),
  );
}

export default function PostDetail({ loaderData }: Route.ComponentProps) {
  const { post } = loaderData;

  return (
    <>
      <AdminTitleBox
        type="Post"
        title={post.title}
        adminPath={`/admin/cms/posts/${post.id}`}
      />
      <PostContent post={post} />
    </>
  );
}
