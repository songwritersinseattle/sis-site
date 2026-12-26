import { createServerValidate } from "@tanstack/react-form-remix";
import { readDbContext } from "~/lib/db-context";
import { formStateFromError } from "~/lib/formErrors";
import { registrationTierFieldStore } from "~/lib/events/tierFieldStore.server";
import {
  addRegistrationTierField,
  deleteRegistrationTierField,
} from "~/lib/events/tierSettings.server";
import {
  TierFieldsList,
  tierFieldFormOptions,
} from "~/components/events/TierFieldsList";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { Route } from "./+types/tier";
import { findCategoryById } from "~/lib/repositories/eventCategories.server";
import { findTierById } from "~/lib/repositories/registrationTiers.server";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const categoryId = Number(params.categoryId);
  const tierId = Number(params.tierId);
  if (isNaN(categoryId) || isNaN(tierId)) {
    throw new Response("Not Found", { status: 404 });
  }

  const tier = await findTierById(db, tierId);
  if (!tier || tier.categoryId !== categoryId) {
    throw new Response("Not Found", { status: 404 });
  }

  const category = await findCategoryById(db, categoryId);
  if (!category) throw new Response("Not Found", { status: 404 });

  const fields = await registrationTierFieldStore.getForTier(undefined, tierId);

  return { tier, category, fields };
}

const serverValidateAddField = createServerValidate({
  ...tierFieldFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.label?.trim()) return "Label is required";
  },
});

export async function action({ request, params }: Route.ActionArgs) {
  const tierId = Number(params.tierId);
  if (isNaN(tierId)) throw new Response("Not Found", { status: 404 });

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "addField": {
      let value;
      try {
        value = await serverValidateAddField(formData);
      } catch (e) {
        return { addFieldFormState: formStateFromError(e) };
      }

      return addRegistrationTierField(tierId, {
        label: value.label.trim(),
        description: value.description.trim() || null,
        fieldType: value.fieldType,
        role: value.role === "" ? null : value.role,
        required: value.required === "true",
      });
    }

    case "deleteField": {
      const id = Number(formData.get("id"));
      return deleteRegistrationTierField(id);
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function RegistrationTierDetail({
  loaderData,
  params,
}: Route.ComponentProps) {
  const { tier, category, fields } = loaderData;

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Event Categories", to: "/admin/events/categories" },
          {
            label: category.name,
            to: `/admin/events/categories/${params.categoryId}`,
          },
          { label: tier.name },
        ]}
      />

      <div>
        <h2 className="font-serif text-2xl font-bold">{tier.name}</h2>
        <p className="text-sm text-gray-500 font-mono mt-1">{tier.slug}</p>
      </div>

      <div>
        <h3 className="font-bold text-lg mb-4">Application Fields</h3>
        <p className="text-sm text-gray-600 mb-4">
          What an applicant fills in when applying to this tier — including what
          to call them and how to reach them. Exactly one field should be marked
          &ldquo;Name&rdquo; and one &ldquo;Email&rdquo; so the roster, admin
          dashboards, and host-contact emails know which answer to use for each.
        </p>
        <TierFieldsList
          fields={fields}
          addActionName="addField"
          deleteActionName="deleteField"
          emptyMessage="No application fields yet — the apply form will have nothing to ask."
        />
      </div>
    </div>
  );
}
