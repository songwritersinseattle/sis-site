import { useMemo, useState } from "react";
import { redirect, useFetcher, useSubmit } from "react-router";
import { and, asc, desc, eq, gte, ilike, isNull, lte } from "drizzle-orm";
import z from "zod";
import { readDbContext } from "~/lib/db-context";
import {
  createStandaloneEvent,
  deleteEvent,
} from "~/lib/events/eventLifecycle.server";
import { eventCategories, eventSeries, events } from "~/lib/db/schema";
import { DataTable } from "~/components/ui/DataTable/DataTable";
import {
  getColumnFilterParam,
  getColumnFilterRangeParam,
} from "~/components/ui/DataTable/columnFilterParams";
import { PaginationControls } from "~/components/ui/DataTable/PaginationControls";
import {
  createAppColumnHelper,
  useAppTable,
} from "~/components/ui/DataTable/tableFactory";
import { useUrlTableState } from "~/components/ui/DataTable/useUrlTableState";
import { ActionMenu } from "~/components/ui/ActionMenu";
import { Box } from "~/components/ui/Box";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { formatEventDate } from "~/lib/dateFormat";
import { useAppForm } from "~/lib/form-contexts";
import { Route } from "./+types/index";
import {
  findCategoryById,
  listCategoryOptions,
} from "~/lib/repositories/eventCategories.server";
import { listSeriesOptions } from "~/lib/repositories/eventSeries.server";
import {
  countEvents,
  findEventById,
  listEventTableRows,
} from "~/lib/repositories/events.server";
import {
  eventAttendeeCountSql,
  eventCategoryIdSql,
  eventLocalDateSql,
  eventTitleSql,
} from "~/lib/events/eventSql";

const PAGE_SIZE = 25;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

// Columns the loader will accept a `?sort=` param for, keyed by the same `id`
// the matching column def uses, so the client only ever asks for a sort the
// server knows how to do.
const SORTABLE_COLUMNS = {
  date: eventLocalDateSql,
  title: eventTitleSql,
  series: eventSeries.name,
  category: eventCategories.name,
  visibility: events.isPublic,
  status: events.status,
  attendees: eventAttendeeCountSql,
} as const;

type SortableColumn = keyof typeof SORTABLE_COLUMNS;

function isSortableColumn(value: string | null): value is SortableColumn {
  return !!value && Object.hasOwn(SORTABLE_COLUMNS, value);
}

const STATUS_VALUES = ["scheduled", "cancelled", "rescheduled"] as const;
type StatusValue = (typeof STATUS_VALUES)[number];
function isStatusValue(value: string | undefined): value is StatusValue {
  return !!value && (STATUS_VALUES as readonly string[]).includes(value);
}

const VISIBILITY_VALUES = { public: true, hidden: false } as const;
type VisibilityValue = keyof typeof VISIBILITY_VALUES;
function isVisibilityValue(
  value: string | undefined,
): value is VisibilityValue {
  return !!value && Object.hasOwn(VISIBILITY_VALUES, value);
}

/** The series filter's value for events that belong to no series. */
const STANDALONE = "standalone";

/**
 * Every event on the site — standalone or part of a series, hidden or
 * public, past or upcoming — as a server-sorted, -filtered and -paginated
 * table. The creation form below it is for standalone events; series events
 * are created from their series.
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const url = new URL(request.url);

  const sortParam = url.searchParams.get("sort");
  const sortColumn: SortableColumn = isSortableColumn(sortParam)
    ? sortParam
    : "date";
  const sortDir: "asc" | "desc" =
    url.searchParams.get("dir") === "asc" ? "asc" : "desc";
  const requestedPageSize = Number(url.searchParams.get("pageSize"));
  const pageSize = PAGE_SIZE_OPTIONS.includes(
    requestedPageSize as (typeof PAGE_SIZE_OPTIONS)[number],
  )
    ? requestedPageSize
    : PAGE_SIZE;

  // Per-column filters, each echoed back so the client's filter controls
  // always match what the loader actually applied. Values are checked against
  // known-safe sets before they drive a DB condition.
  const titleFilter = getColumnFilterParam(url, "title");
  const seriesFilterRaw = getColumnFilterParam(url, "series");
  const seriesFilter =
    seriesFilterRaw === STANDALONE
      ? STANDALONE
      : Number.isInteger(Number(seriesFilterRaw)) && seriesFilterRaw
        ? Number(seriesFilterRaw)
        : undefined;
  const categoryFilterRaw = Number(getColumnFilterParam(url, "category"));
  const categoryFilter = Number.isInteger(categoryFilterRaw)
    ? categoryFilterRaw
    : undefined;
  const visibilityFilterRaw = getColumnFilterParam(url, "visibility");
  const visibilityFilter = isVisibilityValue(visibilityFilterRaw)
    ? visibilityFilterRaw
    : undefined;
  const statusFilterRaw = getColumnFilterParam(url, "status");
  const statusFilter = isStatusValue(statusFilterRaw)
    ? statusFilterRaw
    : undefined;
  const dateFilter = getColumnFilterRangeParam(url, "date");

  const maybeColumnFilters: ({ id: string; value: unknown } | undefined)[] = [
    titleFilter ? { id: "title", value: titleFilter } : undefined,
    seriesFilter !== undefined
      ? { id: "series", value: String(seriesFilter) }
      : undefined,
    categoryFilter !== undefined
      ? { id: "category", value: String(categoryFilter) }
      : undefined,
    visibilityFilter
      ? { id: "visibility", value: visibilityFilter }
      : undefined,
    statusFilter ? { id: "status", value: statusFilter } : undefined,
    dateFilter ? { id: "date", value: dateFilter } : undefined,
  ];
  const columnFilters = maybeColumnFilters.filter(
    (f): f is { id: string; value: unknown } => f !== undefined,
  );

  const whereCondition = and(
    titleFilter ? ilike(eventTitleSql, `%${titleFilter}%`) : undefined,
    seriesFilter === STANDALONE
      ? isNull(events.seriesId)
      : typeof seriesFilter === "number"
        ? eq(events.seriesId, seriesFilter)
        : undefined,
    categoryFilter !== undefined
      ? eq(eventCategoryIdSql, categoryFilter)
      : undefined,
    visibilityFilter
      ? eq(events.isPublic, VISIBILITY_VALUES[visibilityFilter])
      : undefined,
    statusFilter ? eq(events.status, statusFilter) : undefined,
    // Dates are "YYYY-MM-DD" strings, so they compare correctly as text.
    dateFilter?.from ? gte(eventLocalDateSql, dateFilter.from) : undefined,
    dateFilter?.to ? lte(eventLocalDateSql, dateFilter.to) : undefined,
  );

  const totalCount = await countEvents(db, whereCondition);

  // Total first, so a stale `?page=` from before a filter narrowed the result
  // set clamps to the last real page instead of coming back empty.
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const pageIndex = Math.min(
    Math.max(0, Number(url.searchParams.get("page")) || 0),
    pageCount - 1,
  );

  const sortColumnRef = SORTABLE_COLUMNS[sortColumn];
  // `events.id` is a secondary key purely for determinism: without one, ties
  // on the primary column can put a row on two pages or on none.
  const orderBy =
    sortDir === "asc"
      ? [asc(sortColumnRef), asc(events.id)]
      : [desc(sortColumnRef), asc(events.id)];

  const rows = await listEventTableRows(db, {
    where: whereCondition,
    orderBy,
    limit: pageSize,
    offset: pageIndex * pageSize,
  });

  const [categories, seriesList] = await Promise.all([
    listCategoryOptions(db),
    listSeriesOptions(db),
  ]);

  return {
    events: rows.map((row) => ({
      ...row,
      attendeeCount: Number(row.attendeeCount),
    })),
    totalCount,
    sort: sortColumn,
    dir: sortDir,
    columnFilters,
    pageIndex,
    pageSize,
    categories,
    seriesList,
  };
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export async function action({ request, context }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "createEvent": {
      const title = ((formData.get("title") as string) ?? "").trim();
      const date = formData.get("date") as string;
      const startTime = formData.get("startTime") as string;
      const endTime = formData.get("endTime") as string;

      // Every field below is required by the form's own validators, so an
      // invalid value here means a crafted or stale submission — 400 rather
      // than a silently half-built event.
      if (!title) {
        throw new Response("A title is required.", { status: 400 });
      }
      if (!datePattern.test(date) || Number.isNaN(Date.parse(date))) {
        throw new Response(`${date} is not a valid date.`, { status: 400 });
      }
      if (!startTime || !endTime) {
        throw new Response("Start and end times are required.", {
          status: 400,
        });
      }

      // A standalone event's category is what supplies its custom fields and
      // registration tiers — the same role a series' category plays for the
      // events in it.
      const categoryId = Number(formData.get("categoryId"));
      const category = isNaN(categoryId)
        ? undefined
        : await findCategoryById(db, categoryId);
      if (!category) {
        throw new Response("An event category is required.", { status: 400 });
      }

      const event = await createStandaloneEvent({
        categoryId: category.id,
        title,
        date,
        startTime,
        endTime,
      });

      // The event's own management page is where the rest of it gets filled
      // in — location, description, category fields, hosts, attendees.
      return redirect(`/events/${event.id}/manage`);
    }
    case "deleteEvent": {
      const id = Number(formData.get("id"));
      const event = await findEventById(db, id);
      if (!event) throw new Response("Not Found", { status: 404 });
      if (event.seriesId !== null) {
        throw new Response(
          "That event belongs to a series; manage it from its series instead.",
          { status: 400 },
        );
      }
      await deleteEvent(id);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

const createEventFormSchema = z.object({
  title: z.string(),
  categoryId: z.string(),
  date: z.string(),
  startTime: z.string(),
  endTime: z.string(),
});

type CategoryOption = { id: number; name: string };

function CreateEventForm({ categories }: { categories: CategoryOption[] }) {
  const submit = useSubmit();
  const form = useAppForm({
    defaultValues: {
      title: "",
      categoryId: "",
      date: "",
      startTime: "",
      endTime: "",
    },
    onSubmit: ({ value }) =>
      submit(
        { ...createEventFormSchema.encode(value), _action: "createEvent" },
        { method: "post" },
      ),
  });

  return (
    <Box>
      <h3 className="font-bold text-lg mb-4">New Event</h3>
      {categories.length === 0 && (
        <p className="text-red-600 mb-4">
          There are no event categories yet. Create one under{" "}
          <TextLink to="/admin/events/categories">Event Categories</TextLink>{" "}
          before creating an event.
        </p>
      )}
      <p className="text-sm text-gray-600 mb-4">
        Creating the event takes you to its management page, where you can set
        the location, description, category fields, and hosts.
      </p>
      <form.AppForm>
        <form.Form className="flex flex-wrap gap-3 items-end" noValidate>
          <div className="flex-1 min-w-40">
            <form.AppField
              name="title"
              validators={{
                onSubmit: ({ value }) =>
                  !value.trim() ? "Title is required" : undefined,
              }}
              children={(field) => (
                <field.TextField label="Title" required className="w-full" />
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
          <form.AppField
            name="date"
            validators={{
              onSubmit: ({ value }) =>
                !value ? "Date is required" : undefined,
            }}
            children={(field) => (
              <field.TextField label="Date" type="date" required />
            )}
          />
          <form.AppField
            name="startTime"
            validators={{
              onSubmit: ({ value }) =>
                !value ? "Start time is required" : undefined,
            }}
            children={(field) => (
              <field.TextField label="Start time" type="time" required />
            )}
          />
          <form.AppField
            name="endTime"
            validators={{
              onSubmit: ({ value }) =>
                !value ? "End time is required" : undefined,
            }}
            children={(field) => (
              <field.TextField label="End time" type="time" required />
            )}
          />
          <form.SubmitButton>Create</form.SubmitButton>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}

type EventRow = Route.ComponentProps["loaderData"]["events"][number];

const columnHelper = createAppColumnHelper<EventRow>();

export default function AdminEvents({ loaderData }: Route.ComponentProps) {
  const {
    events: eventRows,
    totalCount,
    sort,
    dir,
    columnFilters,
    pageIndex,
    pageSize,
    categories,
    seriesList,
  } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    title: string;
  } | null>(null);
  const deleteFetcher = useFetcher<typeof action>();

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("date", {
          header: "Date",
          cell: ({ getValue }) => (
            <span className="whitespace-nowrap">
              {formatEventDate(getValue())}
            </span>
          ),
          meta: { filter: { type: "dateRange" } },
        }),
        columnHelper.accessor((row) => row.title ?? "Untitled event", {
          id: "title",
          header: "Title",
          cell: ({ row, getValue }) => (
            <>
              <TextLink to={`/events/${row.original.id}/manage`}>
                {getValue()}
              </TextLink>
              {!row.original.isPublic && (
                <span className="ml-2 text-xs bg-gray-200 text-gray-700 rounded-full px-2 py-0.5">
                  Hidden
                </span>
              )}
            </>
          ),
          meta: { filter: { type: "text", placeholder: "Filter title…" } },
        }),
        columnHelper.accessor((row) => row.seriesName ?? "Standalone", {
          id: "series",
          header: "Series",
          cell: ({ row, getValue }) =>
            row.original.seriesId ? (
              <TextLink to={`/admin/events/series/${row.original.seriesId}`}>
                {getValue()}
              </TextLink>
            ) : (
              <span className="text-gray-500">{getValue()}</span>
            ),
          meta: {
            filter: {
              type: "select",
              options: [
                { value: STANDALONE, label: "Standalone" },
                ...seriesList.map((series) => ({
                  value: String(series.id),
                  label: series.name,
                })),
              ],
              label: "Filter series",
            },
          },
        }),
        columnHelper.accessor((row) => row.categoryName ?? "—", {
          id: "category",
          header: "Category",
          meta: {
            filter: {
              type: "select",
              options: categories.map((category) => ({
                value: String(category.id),
                label: category.name,
              })),
              label: "Filter category",
            },
          },
        }),
        columnHelper.accessor((row) => (row.isPublic ? "Public" : "Hidden"), {
          id: "visibility",
          header: "Visibility",
          meta: {
            filter: {
              type: "select",
              options: [
                { value: "public", label: "Public" },
                { value: "hidden", label: "Hidden" },
              ],
              label: "Filter visibility",
            },
          },
        }),
        columnHelper.accessor("status", {
          header: "Status",
          cell: ({ getValue }) => (
            <span className="capitalize">{getValue()}</span>
          ),
          meta: {
            filter: {
              type: "select",
              options: STATUS_VALUES.map((status) => ({
                value: status,
                label: status.charAt(0).toUpperCase() + status.slice(1),
              })),
              label: "Filter status",
            },
          },
        }),
        columnHelper.accessor("attendeeCount", {
          id: "attendees",
          header: "Attendees",
        }),
        columnHelper.display({
          id: "actions",
          header: () => <span className="sr-only">Actions</span>,
          cell: ({ row }) => {
            const event = row.original;
            const title = event.title ?? "Untitled event";
            return (
              <ActionMenu
                label={`Actions for ${title}`}
                items={[
                  { label: "View", to: `/events/${event.id}` },
                  ...MANAGE_TABS.map(({ path, label }) => ({
                    label,
                    to: `/events/${event.id}/manage${path}`,
                  })),
                  // Series events are deleted from their series, like
                  // they're created.
                  ...(event.seriesId === null
                    ? [
                        {
                          label: "Delete",
                          destructive: true,
                          onSelect: () =>
                            setDeleteTarget({ id: event.id, title }),
                        },
                      ]
                    : []),
                ]}
              />
            );
          },
        }),
      ]),
    [categories, seriesList],
  );

  const sorting = useMemo(
    () => [{ id: sort, desc: dir === "desc" }],
    [sort, dir],
  );
  const pagination = useMemo(
    () => ({ pageIndex, pageSize }),
    [pageIndex, pageSize],
  );
  const { onSortingChange, onColumnFiltersChange, onPaginationChange } =
    useUrlTableState({
      sorting,
      columnFilters,
      pagination,
      defaultPageSize: PAGE_SIZE,
    });

  const table = useAppTable({
    data: eventRows,
    columns,
    manualSorting: true,
    manualFiltering: true,
    manualPagination: true,
    enableMultiSort: false,
    rowCount: totalCount,
    state: { sorting, columnFilters, pagination },
    onSortingChange,
    onColumnFiltersChange,
    onPaginationChange,
  });

  return (
    <div className="space-y-8">
      <h2 className="font-serif text-2xl font-bold">Events</h2>

      <p className="text-gray-600">
        Every event on the site. Recurring events are created from their{" "}
        <TextLink to="/admin/events/series">series</TextLink>; one-off events
        are created below.
      </p>

      <div>
        <DataTable table={table} />
        <PaginationControls table={table} pageSizeOptions={PAGE_SIZE_OPTIONS} />
      </div>

      <CreateEventForm categories={categories} />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete event?"
        description={
          <>
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.title}</strong>? Any RSVPs for it will be
            deleted too. This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await deleteFetcher.submit(
            { _action: "deleteEvent", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}

/** The event's own management pages (see routes/events/manage/*). */
const MANAGE_TABS = [
  { path: "", label: "Manage" },
  { path: "/attendees", label: "Attendees" },
  { path: "/registration", label: "Registration" },
  { path: "/publish", label: "Publish" },
  { path: "/access", label: "Access" },
];
