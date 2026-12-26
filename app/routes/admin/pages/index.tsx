import { useState } from "react";
import { useFetcher } from "react-router";
import { getAbility, assertCanOne } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import { deletePage, getPage, listPages } from "~/lib/pageAdmin.server";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { Route } from "./+types/index";

export async function loader({ context }: Route.LoaderArgs) {
  return { pages: await listPages(context.get(readDbContext)) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "deletePage": {
      const id = Number(formData.get("id"));
      if (!Number.isInteger(id)) {
        throw new Response("Bad Request", { status: 400 });
      }
      const page = await getPage(context.get(readDbContext), id);
      if (!page) throw new Response("Not Found", { status: 404 });
      assertCanOne(await getAbility(context), "delete", "Page", page);

      const result = await deletePage(id);
      if (!result.deleted) {
        return {
          error: `"${page.title}" is in the site menu (${result.menuItemCount} ${
            result.menuItemCount === 1 ? "entry" : "entries"
          }). Remove it from the menu before deleting it.`,
        };
      }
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

export default function AdminPages({ loaderData }: Route.ComponentProps) {
  const { pages } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    title: string;
  } | null>(null);
  const deleteFetcher = useFetcher<typeof action>();
  const error =
    deleteFetcher.data && "error" in deleteFetcher.data
      ? deleteFetcher.data.error
      : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-serif text-2xl font-bold">Pages</h2>
        <TextLink to="/admin/cms/pages/new">New page</TextLink>
      </div>

      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}

      {pages.length === 0 ? (
        <p className="text-gray-600">No pages yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-black text-left">
                <th className="pb-2 pr-4">Page</th>
                <th className="pb-2 pr-4">Address</th>
                <th className="pb-2 pr-4">Status</th>
                <th className="pb-2 pr-4">Updated</th>
                <th className="pb-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pages.map((page) => (
                <tr key={page.id} className="border-b border-gray-200">
                  <td className="py-2 pr-4">
                    <TextLink to={`/admin/cms/pages/${page.id}`}>
                      {page.title}
                    </TextLink>
                  </td>
                  <td className="py-2 pr-4 text-sm text-gray-600">
                    /{page.slug}
                  </td>
                  <td className="py-2 pr-4 text-sm">
                    {page.published ? (
                      "Published"
                    ) : (
                      <span className="text-gray-500">Draft</span>
                    )}
                  </td>
                  <td className="py-2 pr-4 text-sm text-gray-600">
                    {UPDATED_FORMAT.format(new Date(page.updatedAt))}
                  </td>
                  <td className="py-2">
                    <Button
                      type="button"
                      className="text-sm bg-red-600 hover:bg-red-800"
                      onClick={() =>
                        setDeleteTarget({ id: page.id, title: page.title })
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
        title="Delete page?"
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
            { _action: "deletePage", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
