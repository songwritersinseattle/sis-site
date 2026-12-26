import { redirect, useFetcher, useSubmit } from "react-router";
import { useState } from "react";
import z from "zod";
import { readDbContext } from "~/lib/db-context";
import { createCategory, deleteCategory } from "~/lib/events/categories.server";
import { Box } from "~/components/ui/Box";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { useAppForm } from "~/lib/form-contexts";
import { slugify } from "~/lib/slugify";
import { Route } from "./+types/index";
import { listCategories } from "~/lib/repositories/eventCategories.server";

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const categories = await listCategories(db);
  return { categories };
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "createCategory": {
      const name = formData.get("name") as string;
      const slug = slugify(name);
      const newCategory = await createCategory({ name, slug });
      return redirect(`/admin/events/categories/${newCategory.id}`);
    }
    case "deleteCategory": {
      const id = Number(formData.get("id"));
      await deleteCategory(id);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

const createCategoryFormSchema = z.object({ name: z.string() });

function CreateCategoryForm() {
  const submit = useSubmit();
  const form = useAppForm({
    defaultValues: { name: "" },
    onSubmit: ({ value }) =>
      submit(
        {
          ...createCategoryFormSchema.encode(value),
          _action: "createCategory",
        },
        { method: "post" },
      ),
  });

  return (
    <Box>
      <h3 className="font-bold text-lg mb-4">New Category</h3>
      <form.AppForm>
        <form.Form className="flex gap-3 items-end" noValidate>
          <div className="flex-1">
            <form.AppField
              name="name"
              validators={{
                onSubmit: ({ value }) =>
                  !value.trim() ? "Name is required" : undefined,
              }}
              children={(field) => (
                <field.TextField label="Name" required className="w-full" />
              )}
            />
          </div>
          <form.SubmitButton>Create</form.SubmitButton>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}

function ColorSwatch({ color }: { color: string | null }) {
  if (!color) return <span className="text-gray-500 text-sm">None</span>;

  return (
    <span className="flex items-center gap-2">
      <span
        aria-hidden
        className="inline-block h-5 w-5 shrink-0 rounded-full border border-black"
        style={{ backgroundColor: color }}
      />
      <span className="text-gray-500 text-sm font-mono">{color}</span>
    </span>
  );
}

export default function AdminEventCategories({
  loaderData,
}: Route.ComponentProps) {
  const { categories } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const deleteFetcher = useFetcher<typeof action>();

  return (
    <div className="space-y-8">
      <h2 className="font-serif text-2xl font-bold">Event Categories</h2>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-black text-left">
              <th className="pb-2 pr-4">Name</th>
              <th className="pb-2 pr-4">Slug</th>
              <th className="pb-2 pr-4">Color</th>
              <th className="pb-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {categories.map((category) => (
              <tr key={category.id} className="border-b border-gray-200">
                <td className="py-2 pr-4">
                  <TextLink to={`/admin/events/categories/${category.id}`}>
                    {category.name}
                  </TextLink>
                </td>
                <td className="py-2 pr-4 text-gray-500 text-sm font-mono">
                  {category.slug}
                </td>
                <td className="py-2 pr-4">
                  <ColorSwatch color={category.color} />
                </td>
                <td className="py-2">
                  <Button
                    type="button"
                    className="text-sm bg-red-600 hover:bg-red-800"
                    onClick={() =>
                      setDeleteTarget({ id: category.id, name: category.name })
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

      <CreateCategoryForm />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete category?"
        description={
          <>
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.name}</strong>? This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await deleteFetcher.submit(
            { _action: "deleteCategory", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
