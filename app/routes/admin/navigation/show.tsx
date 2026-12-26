import { createServerValidate } from "@tanstack/react-form-remix";
import { assertCanOne, getAbility } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import { formStateFromError } from "~/lib/formErrors";
import {
  getNavigationItem,
  getNavigationTree,
  listLinkablePages,
  pageExists,
  updateNavigationItem,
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
import {
  KIND_LABELS,
  NavigationItemForm,
} from "./components/NavigationItemForm";
import { Route } from "./+types/show";

const serverValidate = createServerValidate({
  ...navigationItemFormOptions,
  onServerValidate: () => undefined,
});

async function loadItem(context: Route.LoaderArgs["context"], itemId: string) {
  const id = Number(itemId);
  const item = Number.isInteger(id)
    ? await getNavigationItem(context.get(readDbContext), id)
    : undefined;
  if (!item) throw new Response("Not Found", { status: 404 });
  return item;
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const item = await loadItem(context, params.itemId);
  assertCanOne(await getAbility(context), "update", "NavigationItem", item);

  const db = context.get(readDbContext);
  const tree = await getNavigationTree(db);
  return {
    kind: item.kind,
    heading:
      item.label ?? (item.kind === "divider" ? KIND_LABELS.divider : "Link"),
    initialValues: {
      kind: item.kind,
      label: item.label ?? "",
      target: item.pageId === null && item.kind === "link" ? "path" : "page",
      pageId: item.pageId === null ? "" : String(item.pageId),
      path: item.path ?? "",
      audience: item.audience,
      icon: item.icon ?? "",
      highlight: item.highlight,
      parentId: item.parentId === null ? "" : String(item.parentId),
    } satisfies typeof navigationItemFormOptions.defaultValues,
    pages: await listLinkablePages(db),
    submenus: tree
      .filter((top) => top.kind === "submenu")
      .map((top) => ({ id: top.id, label: top.label ?? "" })),
  };
}

export async function action({ params, request, context }: Route.ActionArgs) {
  const item = await loadItem(context, params.itemId);
  assertCanOne(await getAbility(context), "update", "NavigationItem", item);

  const formData = await request.formData();
  if (formData.get("_action") !== "updateItem") {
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
  const parsed = navigationItemFormSchema.safeParse(values);
  if (!parsed.success) throw new Response("Bad Request", { status: 400 });
  const form = parsed.data;

  const db = context.get(readDbContext);
  // Only a link can be moved to another submenu; the others stay where they are.
  let parentId = item.parentId;
  if (item.kind === "link") {
    const parent = await resolveSubmenuId(db, form.parentId);
    if ("error" in parent) return { error: parent.error };
    parentId = parent.parentId;
  }

  // The kind is the item's own, whatever the form says.
  const result = validateNavigationItem(form, { kind: item.kind, parentId });
  if ("error" in result) return { error: result.error };
  if (
    result.data.pageId !== null &&
    !(await pageExists(db, result.data.pageId))
  ) {
    return { error: "That page doesn't exist any more." };
  }

  await updateNavigationItem(item.id, result.data);
  return { ok: true };
}

export default function AdminNavigationShow({
  loaderData,
}: Route.ComponentProps) {
  const { kind, heading, initialValues, pages, submenus } = loaderData;
  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Navigation", to: "/admin/cms/navigation" },
          { label: heading },
        ]}
      />
      <h2 className="font-serif text-2xl font-bold">{heading}</h2>
      <NavigationItemForm
        actionName="updateItem"
        submitLabel="Save"
        initialValues={initialValues}
        pages={pages}
        submenus={kind === "link" ? submenus : undefined}
      />
    </div>
  );
}
