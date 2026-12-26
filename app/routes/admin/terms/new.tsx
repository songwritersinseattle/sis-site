import { redirect } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import { assertCanAll, getAbility } from "~/lib/ability.server";
import { formStateFromError } from "~/lib/formErrors";
import { createTerm, isTermSlugTakenError } from "~/lib/termAdmin.server";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { termFormOptions, termFormSchema } from "./termForm";
import { validateTermFormValues } from "./termValidation.server";
import { TermForm } from "./components/TermForm";
import { Route } from "./+types/new";

const serverValidate = createServerValidate({
  ...termFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, context }: Route.ActionArgs) {
  assertCanAll(await getAbility(context), "create", "Term");

  const formData = await request.formData();
  if (formData.get("_action") !== "createTerm") {
    throw new Response("Bad Request", { status: 400 });
  }

  let values;
  try {
    values = await serverValidate(formData);
  } catch (e) {
    return { formState: formStateFromError(e) };
  }
  // A kind that isn't a tag or category only comes from a doctored request.
  const parsed = termFormSchema.safeParse(values);
  if (!parsed.success) throw new Response("Bad Request", { status: 400 });
  const parsedData = parsed.data;

  const result = validateTermFormValues(parsedData, { editing: false });
  if ("error" in result) return { error: result.error };

  try {
    const term = await createTerm(parsedData.kind, result.data);
    return redirect(`/admin/cms/terms/${term.id}`);
  } catch (e) {
    if (isTermSlugTakenError(e)) {
      return {
        error: `A ${parsedData.kind} at /${parsedData.kind}/${result.data.slug} already exists.`,
      };
    }
    throw e;
  }
}

export default function AdminTermNew() {
  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Tags and categories", to: "/admin/cms/terms" },
          { label: "New" },
        ]}
      />
      <h2 className="font-serif text-2xl font-bold">New tag or category</h2>
      <TermForm
        actionName="createTerm"
        submitLabel="Create"
        initialValues={termFormOptions.defaultValues}
      />
    </div>
  );
}
