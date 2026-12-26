import { useMemo } from "react";
import { redirect } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import { assertCanAll, getAbility } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import { formStateFromError } from "~/lib/formErrors";
import {
  createNavigationItem,
  getNavigationItem,
  listLinkablePages,
  pageExists,
} from "~/lib/navigationAdmin.server";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import {
  NAVIGATION_FORM_BOOLEANS,
  navigationItemFormOptions,
  navigationItemFormSchema,
} from "./navigationItemForm";
import {
  resolveSubmenuId,
  validateNavigationItem,
} from "./navigationValidation.server";
import { NavigationItemForm } from "./components/NavigationItemForm";
import { Route } from "./+types/new";

const serverValidate = createServerValidate({
  ...navigationItemFormOptions,
  onServerValidate: () => undefined,
});

/** `?parent=7` adds to that submenu; without it, to the top level. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const raw = new URL(request.url).searchParams.get("parent");
  let parent: { id: number; label: string } | null = null;
  if (raw !== null) {
    const item = await getNavigationItem(db, Number(raw));
    if (!item || item.kind !== "submenu") {
      throw new Response("Not Found", { status: 404 });
    }
    parent = { id: item.id, label: item.label ?? "" };
  }
  return { parent, pages: await listLinkablePages(db) };
}

export async function action({ request, context }: Route.ActionArgs) {
  assertCanAll(await getAbility(context), "create", "NavigationItem");

  const formData = await request.formData();
  if (formData.get("_action") !== "createItem") {
    throw new Response("Bad Request", { status: 400 });
  }

  let values;
  try {
    values = await serverValidate(formData, {
      booleans: NAVIGATION_FORM_BOOLEANS,
    });
  } catch (e) {
    return { formState: formStateFromError(e) };
  }
  // A kind or audience that isn't one of ours only comes from a doctored request.
  const parsed = navigationItemFormSchema.safeParse(values);
  if (!parsed.success) throw new Response("Bad Request", { status: 400 });
  const form = parsed.data;

  const db = context.get(readDbContext);
  const parent = await resolveSubmenuId(db, form.parentId);
  if ("error" in parent) return { error: parent.error };

  const result = validateNavigationItem(form, {
    kind: form.kind,
    parentId: parent.parentId,
  });
  if ("error" in result) return { error: result.error };
  if (
    result.data.pageId !== null &&
    !(await pageExists(db, result.data.pageId))
  ) {
    return { error: "That page doesn't exist any more." };
  }

  await createNavigationItem(result.data);
  return redirect("/admin/cms/navigation");
}

export default function AdminNavigationNew({
  loaderData,
}: Route.ComponentProps) {
  const { parent, pages } = loaderData;
  // Stable between renders: the form re-reads its initial values whenever
  // they change identity, which would throw away what is being typed.
  const initialValues = useMemo(
    () => ({
      ...navigationItemFormOptions.defaultValues,
      parentId: parent ? String(parent.id) : "",
    }),
    [parent],
  );
  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Navigation", to: "/admin/cms/navigation" },
          { label: "Add" },
        ]}
      />
      <h2 className="font-serif text-2xl font-bold">
        {parent ? `Add to ${parent.label}` : "Add to the menu"}
      </h2>
      <NavigationItemForm
        actionName="createItem"
        submitLabel="Add"
        initialValues={initialValues}
        pages={pages}
      />
    </div>
  );
}
