import { useState } from "react";
import { useFetcher } from "react-router";
import { assertCanOne, getAbility } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import {
  deleteTerm,
  getTerm,
  listTermsWithCounts,
  type TermListItem,
} from "~/lib/termAdmin.server";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { Route } from "./+types/index";

export async function loader({ context }: Route.LoaderArgs) {
  return { terms: await listTermsWithCounts(context.get(readDbContext)) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "deleteTerm": {
      const id = Number(formData.get("id"));
      if (!Number.isInteger(id)) {
        throw new Response("Bad Request", { status: 400 });
      }
      const term = await getTerm(context.get(readDbContext), id);
      if (!term) throw new Response("Not Found", { status: 404 });
      assertCanOne(await getAbility(context), "delete", "Term", term);

      await deleteTerm(id);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

function postCountText(count: number) {
  return `${count} ${count === 1 ? "post" : "posts"}`;
}

function TermTable({
  heading,
  terms,
  onDelete,
}: {
  heading: string;
  terms: TermListItem[];
  onDelete: (term: TermListItem) => void;
}) {
  return (
    <section className="space-y-2">
      <h3 className="font-serif text-xl font-bold">{heading}</h3>
      {terms.length === 0 ? (
        <p className="text-gray-600">None yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-black text-left">
                <th className="pb-2 pr-4">Name</th>
                <th className="pb-2 pr-4">Used by</th>
                <th className="pb-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => (
                <tr key={term.id} className="border-b border-gray-200">
                  <td className="py-2 pr-4">
                    <TextLink to={`/admin/cms/terms/${term.id}`}>
                      {term.name}
                    </TextLink>
                    <div className="text-sm text-gray-600">
                      /{term.kind}/{term.slug}
                    </div>
                  </td>
                  <td className="py-2 pr-4 text-sm">
                    {postCountText(term.postCount)}
                  </td>
                  <td className="py-2">
                    <Button
                      type="button"
                      className="text-sm bg-red-600 hover:bg-red-800"
                      onClick={() => onDelete(term)}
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
    </section>
  );
}

export default function AdminTerms({ loaderData }: Route.ComponentProps) {
  const { terms } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<TermListItem | null>(null);
  const deleteFetcher = useFetcher<typeof action>();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-serif text-2xl font-bold">Tags and categories</h2>
        <TextLink to="/admin/cms/terms/new">New tag or category</TextLink>
      </div>

      <TermTable
        heading="Categories"
        terms={terms.filter((term) => term.kind === "category")}
        onDelete={setDeleteTarget}
      />
      <TermTable
        heading="Tags"
        terms={terms.filter((term) => term.kind === "tag")}
        onDelete={setDeleteTarget}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Delete ${deleteTarget?.kind ?? "tag"}?`}
        description={
          <>
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.name}</strong>? It will be taken off{" "}
            {postCountText(deleteTarget?.postCount ?? 0)}, and its page at /
            {deleteTarget?.kind}/{deleteTarget?.slug} will stop working. To keep
            those posts under another {deleteTarget?.kind}, merge this one into
            it instead.
          </>
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await deleteFetcher.submit(
            { _action: "deleteTerm", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
