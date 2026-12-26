import { createServerValidate } from "@tanstack/react-form-remix";
import { readDbContext } from "~/lib/db-context";
import {
  ClassifiedCategoryNameTakenError,
  updateClassifiedCategory,
} from "~/lib/classifiedCategories.server";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { formStateFromError } from "~/lib/formErrors";
import {
  classifiedCategoryFormError,
  classifiedCategoryFormOptions,
  classifiedCategoryFormSchema,
  validateClassifiedCategoryFormValues,
} from "./classifiedCategoryForm";
import { ClassifiedCategoryForm } from "./components/ClassifiedCategoryForm";
import { Route } from "./+types/show";
import { findCategoryById } from "~/lib/repositories/classifiedCategories.server";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const categoryId = Number(params.categoryId);
  if (!Number.isInteger(categoryId)) {
    throw new Response("Not Found", { status: 404 });
  }

  const category = await findCategoryById(db, categoryId);
  if (!category) throw new Response("Not Found", { status: 404 });

  return {
    initialValues: { name: category.name },
  };
}

const serverValidateUpdate = createServerValidate({
  ...classifiedCategoryFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, params }: Route.ActionArgs) {
  const categoryId = Number(params.categoryId);
  if (!Number.isInteger(categoryId)) {
    throw new Response("Not Found", { status: 404 });
  }

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "updateCategory": {
      let parsedData;
      try {
        parsedData = classifiedCategoryFormSchema.parse(
          await serverValidateUpdate(formData),
        );
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      const result = validateClassifiedCategoryFormValues(parsedData);
      if ("error" in result) {
        return classifiedCategoryFormError(result.error);
      }
      try {
        await updateClassifiedCategory(categoryId, result.data);
      } catch (e) {
        if (e instanceof ClassifiedCategoryNameTakenError) {
          return classifiedCategoryFormError(e.message);
        }
        throw e;
      }
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AdminClassifiedCategoryShow({
  loaderData,
}: Route.ComponentProps) {
  const { initialValues } = loaderData;

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          {
            label: "Classified Categories",
            to: "/admin/classifieds/categories",
          },
          { label: initialValues.name },
        ]}
      />

      <h2 className="font-serif text-2xl font-bold">{initialValues.name}</h2>

      <ClassifiedCategoryForm
        actionName="updateCategory"
        submitLabel="Save"
        initialValues={initialValues}
      />
    </div>
  );
}
