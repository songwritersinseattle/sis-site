import { eventLocalSchedule } from "~/lib/events/eventTime";
import { redirect, useFetcher, useSubmit } from "react-router";
import { useState } from "react";
import z from "zod";
import { readDbContext } from "~/lib/db-context";
import { createSeries, deleteSeries } from "~/lib/events/seriesAdmin.server";
import { Box } from "~/components/ui/Box";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { RequestsTable } from "~/components/SeriesAdmin/RequestsTable";
import { useAppForm } from "~/lib/form-contexts";
import { slugify } from "~/lib/slugify";
import {
  acceptPerformerRequestAndNotify,
  rejectPerformerRequestAndNotify,
} from "~/lib/events/applicationNotifications.server";
import { toRequestDisplay } from "~/lib/events/display";
import { attachPastPerformances } from "~/lib/events/applicantHistory.server";
import { attachApplicantProfiles } from "~/lib/events/applicantProfile.server";
import { reassignRegistrationRequest } from "~/lib/events/requestReassignment.server";
import { getEventTierFieldsForPairs } from "~/lib/events/tiers.server";
import { capacityKey } from "~/lib/events/capacity.server";
import { Route } from "./+types/index";
import {
  findCategoryById,
  listCategoryOptions,
} from "~/lib/repositories/eventCategories.server";
import { listRequestsWithEventAndTier } from "~/lib/repositories/registrationRequests.server";
import { listSeriesWithCategoryName } from "~/lib/repositories/eventSeries.server";

export async function loader({ context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const seriesRows = await listSeriesWithCategoryName(db);
  const seriesList = seriesRows.map(({ category, ...series }) => ({
    ...series,
    categoryName: category?.name ?? null,
  }));

  const categories = await listCategoryOptions(db);

  const rawRequests = await listRequestsWithEventAndTier(db);

  const seriesNameMap = Object.fromEntries(
    seriesList.map((s) => [s.id, s.name]),
  );

  const fieldsByPair = await getEventTierFieldsForPairs(
    rawRequests.map((r) => ({
      eventId: r.request.eventId,
      tierId: r.request.tierId,
    })),
  );

  const requests = await attachApplicantProfiles(
    await attachPastPerformances(
      rawRequests.map(({ request, seriesId, tierName, ...event }) => {
        const { date } = eventLocalSchedule(event);
        return toRequestDisplay(
          request,
          fieldsByPair.get(capacityKey(request.eventId, request.tierId)) ?? [],
          seriesId !== null
            ? `${seriesNameMap[seriesId] ?? "Unknown"} — ${date}`
            : date,
          tierName,
        );
      }),
    ),
  );

  return { seriesList, categories, requests };
}

export async function action({ request, context }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "createSeries": {
      const name = formData.get("name") as string;
      const slug = slugify(name);
      // Every series needs a category — it's what supplies the series' custom
      // fields and its events' registration tiers. The picker in the form is
      // required, so anything missing or bogus here is a crafted submission.
      const categoryId = Number(formData.get("categoryId"));
      const category = isNaN(categoryId)
        ? undefined
        : await findCategoryById(db, categoryId);
      if (!category) {
        throw new Response("An event category is required.", { status: 400 });
      }
      const newSeries = await createSeries({
        name,
        slug,
        categoryId: category.id,
      });
      return redirect(`/admin/events/series/${newSeries.id}`);
    }
    case "deleteSeries": {
      const id = Number(formData.get("id"));
      await deleteSeries(id);
      return { ok: true };
    }
    case "approveRequest": {
      const requestId = Number(formData.get("requestId"));
      return acceptPerformerRequestAndNotify(requestId);
    }
    case "rejectRequest": {
      const requestId = Number(formData.get("requestId"));
      return rejectPerformerRequestAndNotify(requestId);
    }
    case "reassignRequest": {
      const requestId = Number(formData.get("requestId"));
      const targetEventId = Number(formData.get("targetEventId"));
      return reassignRegistrationRequest(requestId, targetEventId);
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

const createSeriesFormSchema = z.object({
  name: z.string(),
  categoryId: z.string(),
});

type CategoryOption = { id: number; name: string };

function CreateSeriesForm({ categories }: { categories: CategoryOption[] }) {
  const submit = useSubmit();
  const form = useAppForm({
    defaultValues: { name: "", categoryId: "" },
    onSubmit: ({ value }) =>
      submit(
        { ...createSeriesFormSchema.encode(value), _action: "createSeries" },
        { method: "post" },
      ),
  });

  return (
    <Box>
      <h3 className="font-bold text-lg mb-4">New Series</h3>
      {categories.length === 0 && (
        <p className="text-red-600 mb-4">
          There are no event categories yet. Create one under{" "}
          <TextLink to="/admin/events/categories">Event Categories</TextLink>{" "}
          before creating a series.
        </p>
      )}
      <form.AppForm>
        <form.Form className="flex flex-wrap gap-3 items-end" noValidate>
          <div className="flex-1 min-w-40">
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
          <form.AppField
            name="categoryId"
            validators={{
              onSubmit: ({ value }) =>
                !value ? "Category is required" : undefined,
            }}
            children={(field) => (
              <field.SelectField
                label="Category"
                required
                options={[
                  { value: "", label: "Choose a category…" },
                  ...categories.map((category) => ({
                    value: String(category.id),
                    label: category.name,
                  })),
                ]}
              />
            )}
          />
          <form.SubmitButton>Create</form.SubmitButton>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}

export default function AdminSeriesIndex({ loaderData }: Route.ComponentProps) {
  const { seriesList, categories, requests } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const deleteFetcher = useFetcher<typeof action>();

  return (
    <div className="space-y-8">
      <h2 className="font-serif text-2xl font-bold">Event Series</h2>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-black text-left">
              <th className="pb-2 pr-4">Name</th>
              <th className="pb-2 pr-4">Category</th>
              <th className="pb-2 pr-4">Status</th>
              <th className="pb-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {seriesList.map((series) => (
              <tr key={series.id} className="border-b border-gray-200">
                <td className="py-2 pr-4">
                  <TextLink to={`/admin/events/series/${series.id}`}>
                    {series.name}
                  </TextLink>
                </td>
                <td className="py-2 pr-4">{series.categoryName ?? "—"}</td>
                <td className="py-2 pr-4">
                  {series.isActive ? "Active" : "Inactive"}
                </td>
                <td className="py-2">
                  <Button
                    type="button"
                    className="text-sm bg-red-600 hover:bg-red-800"
                    onClick={() =>
                      setDeleteTarget({ id: series.id, name: series.name })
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

      <CreateSeriesForm categories={categories} />

      {/* Always true here: this route tree requires canManageAllSeries at
          the layout level (#181). */}
      <RequestsTable
        requests={requests}
        title="All Requests"
        canReview={() => true}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete series?"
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
            { _action: "deleteSeries", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
