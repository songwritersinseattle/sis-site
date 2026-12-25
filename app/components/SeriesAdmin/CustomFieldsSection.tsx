import { useFetcher } from "react-router";
import { Box } from "~/components/ui/Box";
import { FieldInputs } from "~/components/forms/FieldInputs";
import type { categoryFields } from "~/lib/db/schema";
import type { InferSelectModel } from "drizzle-orm";

type CategoryField = InferSelectModel<typeof categoryFields>;

type Props = {
  fields: CategoryField[];
  values: Record<string, string | null> | null | undefined;
};

export function CustomFieldsSection({ fields, values }: Props) {
  const fetcher = useFetcher<{ ok: boolean }>();

  if (fields.length === 0) return null;

  return (
    <Box className="mb-6">
      <h3 className="font-serif text-xl font-bold mb-4">Category fields</h3>
      <fetcher.Form method="post">
        <input type="hidden" name="_action" value="updateCustomFields" />
        <FieldInputs fields={fields} defaultValues={values} />
        <div className="flex items-center gap-3 mt-4">
          <button
            type="submit"
            className="border-2 border-black bg-black text-white px-4 py-2 font-bold hover:bg-gray-800 disabled:opacity-50"
            disabled={fetcher.state !== "idle"}
          >
            {fetcher.state !== "idle" ? "Saving…" : "Save"}
          </button>
          {fetcher.state === "idle" && fetcher.data?.ok && (
            <span className="text-green-700 text-sm">Saved!</span>
          )}
        </div>
      </fetcher.Form>
    </Box>
  );
}
