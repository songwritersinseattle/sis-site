import { useState } from "react";
import { useFetcher } from "react-router";
import { getAbility, assertCanOne } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import { formatPostDate } from "~/lib/postDate";
import { deletePost, getPost, listPosts } from "~/lib/postAdmin.server";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { Route } from "./+types/index";

export async function loader({ context }: Route.LoaderArgs) {
  return { posts: await listPosts(context.get(readDbContext)) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "deletePost": {
      const id = Number(formData.get("id"));
      if (!Number.isInteger(id)) {
        throw new Response("Bad Request", { status: 400 });
      }
      const post = await getPost(context.get(readDbContext), id);
      if (!post) throw new Response("Not Found", { status: 404 });
      assertCanOne(await getAbility(context), "delete", "Post", post);

      await deletePost(id);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

const UPDATED_FORMAT = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "America/Los_Angeles",
});

export default function AdminPosts({ loaderData }: Route.ComponentProps) {
  const { posts } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    title: string;
  } | null>(null);
  const deleteFetcher = useFetcher<typeof action>();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-serif text-2xl font-bold">Posts</h2>
        <TextLink to="/admin/cms/posts/new">New post</TextLink>
      </div>

      {posts.length === 0 ? (
        <p className="text-gray-600">No posts yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-black text-left">
                <th className="pb-2 pr-4">Post</th>
                <th className="pb-2 pr-4">Author</th>
                <th className="pb-2 pr-4">Status</th>
                <th className="pb-2 pr-4">Updated</th>
                <th className="pb-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {posts.map((post) => (
                <tr key={post.id} className="border-b border-gray-200">
                  <td className="py-2 pr-4">
                    <TextLink to={`/admin/cms/posts/${post.id}`}>
                      {post.title}
                    </TextLink>
                    <div className="text-sm text-gray-600">
                      /posts/{post.slug}
                    </div>
                  </td>
                  <td className="py-2 pr-4 text-sm">{post.authorName}</td>
                  <td className="py-2 pr-4 text-sm">
                    {post.publishedAt ? (
                      formatPostDate(new Date(post.publishedAt))
                    ) : (
                      <span className="text-gray-500">Draft</span>
                    )}
                  </td>
                  <td className="py-2 pr-4 text-sm text-gray-600">
                    {UPDATED_FORMAT.format(new Date(post.updatedAt))}
                  </td>
                  <td className="py-2">
                    <Button
                      type="button"
                      className="text-sm bg-red-600 hover:bg-red-800"
                      onClick={() =>
                        setDeleteTarget({ id: post.id, title: post.title })
                      }
                    >
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete post?"
        description={
          <>
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.title}</strong>? Its address will stop
            working, and links to it will break. Its earlier versions are kept.
            To just hide it, unpublish it instead.
          </>
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await deleteFetcher.submit(
            { _action: "deletePost", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
