import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { useFetcher } from "react-router";
import { formOptions } from "@tanstack/react-form";
import type { InferSelectModel } from "drizzle-orm";
import z from "zod";
import { Box } from "~/components/ui/Box";
import { tierIdentityColumns } from "~/components/events/tierIdentityColumns";
import type { registrationTiers } from "~/lib/db/schema";
import { useAppForm } from "~/lib/form-contexts";
import { DeleteConfirmTable } from "./DeleteConfirmTable";

export const addTierSchema = z.object({
  name: z.string(),
  requiresApproval: z.enum(["true", "false"]),
  isPublic: z.enum(["true", "false"]),
  showNamesOnCards: z.enum(["true", "false"]),
});

export const addTierFormOptions = formOptions({
  defaultValues: {
    name: "",
    requiresApproval: "false" as "true" | "false",
    isPublic: "true" as "true" | "false",
    showNamesOnCards: "false" as "true" | "false",
  },
});

type RegistrationTier = InferSelectModel<typeof registrationTiers>;

function AddTierForm() {
  const { fetcher, errors } = useFormFetcher();

  const form = useAppForm({
    ...addTierFormOptions,
    onSubmit: ({ value }) =>
      fetcher.submit(
        {
          name: value.name,
          requiresApproval: value.requiresApproval,
          isPublic: value.isPublic,
          showNamesOnCards: value.showNamesOnCards,
          _action: "addTier",
        },
        { method: "post" },
      ),
  });

  return (
    <form.AppForm>
      <form.Form className="space-y-3" noValidate>
        <div className="flex flex-wrap gap-3 items-end">
          <div className="flex-1">
            <form.AppField
              name="name"
              children={(field) => <field.TextField label="Name" required />}
            />
          </div>
          <div className="w-36">
            <form.AppField
              name="isPublic"
              children={(field) => (
                <field.SelectField
                  label="Visibility"
                  options={[
                    { value: "true", label: "Public" },
                    { value: "false", label: "Private" },
                  ]}
                />
              )}
            />
          </div>
          <div className="w-44">
            <form.AppField
              name="requiresApproval"
              children={(field) => (
                <field.SelectField
                  label="Requires Approval"
                  options={[
                    { value: "false", label: "No" },
                    { value: "true", label: "Yes" },
                  ]}
                />
              )}
            />
          </div>
          <div className="w-60 shrink-0">
            <form.AppField
              name="showNamesOnCards"
              children={(field) => (
                <field.SelectField
                  label="Show names on event cards"
                  options={[
                    { value: "false", label: "No" },
                    { value: "true", label: "Yes" },
                  ]}
                />
              )}
            />
          </div>
        </div>
        <FormErrors errors={errors} />
        <form.SubmitButton>Add Tier</form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}

export function TiersPanel({
  categoryId,
  tiers,
}: {
  categoryId: number;
  tiers: RegistrationTier[];
}) {
  const deleteFetcher = useFetcher();
  const updateFetcher = useFetcher<{ ok?: boolean; error?: string }>();

  return (
    <Box>
      <h3 className="font-bold text-lg mb-4">Registration Tiers</h3>
      <updateFetcher.Form method="post">
        <input type="hidden" name="_action" value="updateTiers" />
        <DeleteConfirmTable
          rows={tiers}
          columns={[
            ...tierIdentityColumns<RegistrationTier>(categoryId, (t) => t.id, {
              editable: true,
            }),
            {
              header: "Slug",
              render: (t) => t.slug,
              className: "py-2 pr-4 text-gray-500 text-sm font-mono",
            },
          ]}
          getId={(t) => t.id}
          getLabel={(t) => t.name}
          emptyMessage="No registration tiers yet."
          itemDescription="tier"
          onDelete={(id) =>
            deleteFetcher.submit(
              { _action: "deleteTier", id: String(id) },
              { method: "post" },
            )
          }
        />
        {tiers.length > 0 && (
          <div className="flex items-center gap-3 mb-6">
            <button
              type="submit"
              className="border-2 border-black bg-black text-white px-4 py-2 font-bold hover:bg-gray-800 disabled:opacity-50"
              disabled={updateFetcher.state !== "idle"}
            >
              {updateFetcher.state !== "idle" ? "Saving…" : "Save"}
            </button>
            {updateFetcher.state === "idle" && updateFetcher.data?.ok && (
              <span className="text-green-700 text-sm">Saved!</span>
            )}
            {updateFetcher.data?.error && (
              <span className="text-red-600 text-sm">
                {updateFetcher.data.error}
              </span>
            )}
          </div>
        )}
      </updateFetcher.Form>
      <h4 className="font-semibold mb-3">Add Tier</h4>
      <AddTierForm />
    </Box>
  );
}
