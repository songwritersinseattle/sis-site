import { redirect, useFetcher } from "react-router";
import { useState } from "react";
import { createServerValidate } from "@tanstack/react-form-remix";
import { readDbContext } from "~/lib/db-context";
import {
  ClassifiedCategoryInUseError,
  ClassifiedCategoryListChangedError,
  ClassifiedCategoryNameTakenError,
  createClassifiedCategory,
  deleteClassifiedCategory,
  listClassifiedCategoriesWithAdCounts,
  reorderClassifiedCategories,
} from "~/lib/classifiedCategories.server";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { formStateFromError } from "~/lib/formErrors";
import {
  classifiedCategoryFormError,
  classifiedCategoryFormOptions,
  classifiedCategoryFormSchema,
  validateClassifiedCategoryFormValues,
} from "./classifiedCategoryForm";
import { ClassifiedCategoryForm } from "./components/ClassifiedCategoryForm";
import { SortableCategoryTable } from "./components/SortableCategoryTable";
import { Route } from "./+types/index";

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  return { categories: await listClassifiedCategoriesWithAdCounts(db) };
}

// Blank/duplicate-name checks run after zod parsing, in
// validateClassifiedCategoryFormValues, not in onServerValidate.
const serverValidateCreate = createServerValidate({
  ...classifiedCategoryFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "createCategory": {
      let parsedData;
      try {
        parsedData = classifiedCategoryFormSchema.parse(
          await serverValidateCreate(formData),
        );
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      const result = validateClassifiedCategoryFormValues(parsedData);
      if ("error" in result) {
        return classifiedCategoryFormError(result.error);
      }
      try {
        await createClassifiedCategory(result.data);
        return redirect(`/admin/classifieds/categories`);
      } catch (e) {
        if (e instanceof ClassifiedCategoryNameTakenError) {
          return classifiedCategoryFormError(e.message);
        }
        throw e;
      }
    }
    case "deleteCategory": {
      const id = Number(formData.get("id"));
      if (!Number.isInteger(id)) {
        throw new Response("Bad Request", { status: 400 });
      }
      try {
        await deleteClassifiedCategory(id);
      } catch (e) {
        if (e instanceof ClassifiedCategoryInUseError) {
          return {
            error: `This category still has ${e.adCount} ad${e.adCount === 1 ? "" : "s"}. Move or remove ${e.adCount === 1 ? "it" : "them"} before deleting the category.`,
          };
        }
        throw e;
      }
      return { ok: true };
    }
    case "reorderCategories": {
      const ids = formData.getAll("id").map(Number);
      if (!ids.every(Number.isInteger)) {
        throw new Response("Bad Request", { status: 400 });
      }
      try {
        await reorderClassifiedCategories(ids);
      } catch (e) {
        if (e instanceof ClassifiedCategoryListChangedError) {
          return {
            reorderError:
              "The category list changed while you were reordering. It has been reloaded; try again.",
          };
        }
        throw e;
      }
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AdminClassifiedCategories({
  loaderData,
}: Route.ComponentProps) {
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const deleteFetcher = useFetcher<typeof action>();
  const deleteError =
    deleteFetcher.state === "idle" &&
    deleteFetcher.data &&
    "error" in deleteFetcher.data
      ? deleteFetcher.data.error
      : null;

  // Show the dropped order straight away: while the save (and the reload
  // after it) is in flight, follow the ids being submitted. If the save
  // fails, the fetcher goes idle and the loader's order shows again.
  const reorderFetcher = useFetcher<typeof action>();
  const submittedIds = reorderFetcher.formData?.getAll("id").map(Number);
  const categories = submittedIds
    ? submittedIds.flatMap((id) => {
        const category = loaderData.categories.find((c) => c.id === id);
        return category ? [category] : [];
      })
    : loaderData.categories;
  const reorderError =
    reorderFetcher.state === "idle" &&
    reorderFetcher.data &&
    "reorderError" in reorderFetcher.data
      ? reorderFetcher.data.reorderError
      : null;

  function saveOrder(orderedIds: number[]) {
    const formData = new FormData();
    formData.set("_action", "reorderCategories");
    for (const id of orderedIds) formData.append("id", String(id));
    reorderFetcher.submit(formData, { method: "post" });
  }

  return (
    <div className="space-y-8">
      <h2 className="font-serif text-2xl font-bold">Classified Categories</h2>

      {(deleteError ?? reorderError) && (
        <p role="alert" className="text-red-600 text-sm">
          {deleteError ?? reorderError}
        </p>
      )}

      {categories.length === 0 ? (
        <p className="text-gray-600">
          No categories yet. Members can&rsquo;t post classified ads until you
          add at least one.
        </p>
      ) : (
        <SortableCategoryTable
          categories={categories}
          onReorder={saveOrder}
          onDelete={(category) =>
            setDeleteTarget({ id: category.id, name: category.name })
          }
        />
      )}

      <div>
        <h3 className="font-bold text-lg mb-4">New Category</h3>
        <ClassifiedCategoryForm
          actionName="createCategory"
          submitLabel="Create"
          initialValues={classifiedCategoryFormOptions.defaultValues}
        />
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete category?"
        description={
          <>
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.name}</strong>? A category that still has ads
            can&rsquo;t be deleted.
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
