import { redirect } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import { assertCanAll, getAbility } from "~/lib/ability.server";
import { userContext } from "~/lib/auth-context";
import { formLevelError, formStateFromError } from "~/lib/formErrors";
import { isSlugTakenError } from "~/lib/contentAdmin.server";
import { createPage } from "~/lib/pageAdmin.server";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import {
  PAGE_FORM_BOOLEANS,
  pageFormOptions,
  pageFormSchema,
} from "./pageForm";
import { validatePageFormValues } from "./pageValidation.server";
import { PageForm } from "./components/PageForm";
import { Route } from "./+types/new";

// The checks that need the parsed value (slug rules) run in
// validatePageFormValues, as in the banners admin.
const serverValidate = createServerValidate({
  ...pageFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, context }: Route.ActionArgs) {
  assertCanAll(await getAbility(context), "create", "Page");

  const formData = await request.formData();
  if (formData.get("_action") !== "createPage") {
    throw new Response("Bad Request", { status: 400 });
  }

  let parsedData;
  try {
    parsedData = pageFormSchema.parse(
      await serverValidate(formData, { booleans: PAGE_FORM_BOOLEANS }),
    );
  } catch (e) {
    return { formState: formStateFromError(e) };
  }
  const result = validatePageFormValues(parsedData);
  if ("error" in result) return formLevelError(result.error);

  try {
    const page = await createPage(result.data, context.get(userContext)!.id);
    return redirect(`/admin/cms/pages/${page.id}`);
  } catch (e) {
    if (isSlugTakenError(e)) {
      return formLevelError(`A page at /${result.data.slug} already exists.`);
    }
    throw e;
  }
}

export default function AdminPageNew() {
  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Pages", to: "/admin/cms/pages" },
          { label: "New page" },
        ]}
      />
      <h2 className="font-serif text-2xl font-bold">New page</h2>
      <PageForm
        actionName="createPage"
        submitLabel="Create"
        initialValues={pageFormOptions.defaultValues}
        editorMode="wysiwyg"
      />
    </div>
  );
}
