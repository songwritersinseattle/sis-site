import { useMemo, useState } from "react";
import { useFetcher } from "react-router";
import { and, asc, desc, eq, gte, ilike, isNull, lte, or } from "drizzle-orm";
import { requireCanAllMiddleware } from "~/lib/auth-middleware";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import {
  deactivateUsers,
  deleteUser,
  reactivateUsers,
} from "~/lib/users.server";
import { ROLES, user, type Role } from "~/lib/db/authSchema";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { DataTable } from "~/components/ui/DataTable/DataTable";
import {
  getColumnFilterListParam,
  getColumnFilterParam,
  getColumnFilterRangeParam,
} from "~/components/ui/DataTable/columnFilterParams";
import { PaginationControls } from "~/components/ui/DataTable/PaginationControls";
import {
  createAppColumnHelper,
  useAppTable,
} from "~/components/ui/DataTable/tableFactory";
import { useUrlTableState } from "~/components/ui/DataTable/useUrlTableState";
import { Route } from "./+types/users";
import {
  countUsersWhere,
  listUsersWithRolesWhere,
} from "~/lib/repositories/user.server";
import { userHasAnyRoleCondition } from "~/lib/repositories/userRoles.server";

type UserRow = Route.ComponentProps["loaderData"]["users"][number];

const columnHelper = createAppColumnHelper<UserRow>();

const PAGE_SIZE = 25;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

// Columns the loader will accept a `?sort=` param for. Keyed by the same
// `id` the matching column def below uses, so the client only ever asks for
// a sort the server actually knows how to do — sorting by `roles` would
// need a join/subquery ordering by an aggregated value, not worth it for a
// rarely-sorted column, so it's left filter-only (via `?f_roles=`).
const SORTABLE_COLUMNS = {
  name: user.name,
  email: user.email,
  status: user.banned,
  emailVerified: user.emailVerified,
  createdAt: user.createdAt,
} as const;

type SortableColumn = keyof typeof SORTABLE_COLUMNS;

function isSortableColumn(value: string | null): value is SortableColumn {
  return !!value && Object.hasOwn(SORTABLE_COLUMNS, value);
}

// Allow-listed values for the "status"/"emailVerified" select filters, same
// reasoning as SORTABLE_COLUMNS: never let a URL param drive a DB condition
// without checking it against a known-safe set first.
//
// "active" is the *default* (see the loader below), not merely one choice
// among others — an absent or unrecognized `?f_status=` means "hide
// deactivated accounts," the same way an absent `?sort=` falls back to
// `createdAt`. "all" is a real, explicitly-selectable value (not the same
// as "unset") so admins can still ask to see every account, deactivated
// ones included.
const STATUS_FILTER_VALUES = ["active", "deactivated", "all"] as const;
type StatusFilterValue = (typeof STATUS_FILTER_VALUES)[number];
function isStatusFilterValue(
  value: string | undefined,
): value is StatusFilterValue {
  return !!value && (STATUS_FILTER_VALUES as readonly string[]).includes(value);
}

const EMAIL_VERIFIED_FILTER_VALUES = { yes: true, no: false } as const;
type EmailVerifiedFilterValue = keyof typeof EMAIL_VERIFIED_FILTER_VALUES;
function isEmailVerifiedFilterValue(
  value: string | undefined,
): value is EmailVerifiedFilterValue {
  return !!value && Object.hasOwn(EMAIL_VERIFIED_FILTER_VALUES, value);
}

export const middleware = [requireCanAllMiddleware("manage", "User")];

export async function loader({ context, request }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const currentUserId = context.get(userContext)!.id;
  const url = new URL(request.url);

  const sortParam = url.searchParams.get("sort");
  const sortColumn: SortableColumn = isSortableColumn(sortParam)
    ? sortParam
    : "createdAt";
  const sortDir: "asc" | "desc" =
    url.searchParams.get("dir") === "asc" ? "asc" : "desc";
  const requestedPageSize = Number(url.searchParams.get("pageSize"));
  const pageSize = PAGE_SIZE_OPTIONS.includes(
    requestedPageSize as (typeof PAGE_SIZE_OPTIONS)[number],
  )
    ? requestedPageSize
    : PAGE_SIZE;

  // Per-column filters. Each one is echoed back below so the client's
  // `columnFilters` state — and thus what's shown in each filter control —
  // always matches what the loader actually applied.
  const nameFilter = getColumnFilterParam(url, "name");
  const emailFilter = getColumnFilterParam(url, "email");
  const rolesFilterRaw = getColumnFilterListParam(url, "roles");
  const rolesFilter = rolesFilterRaw?.filter((role): role is Role =>
    (ROLES as readonly string[]).includes(role),
  );
  const statusFilterRaw = getColumnFilterParam(url, "status");
  const statusFilter: StatusFilterValue = isStatusFilterValue(statusFilterRaw)
    ? statusFilterRaw
    : "active";
  const emailVerifiedFilterRaw = getColumnFilterParam(url, "emailVerified");
  const emailVerifiedFilter = isEmailVerifiedFilterValue(emailVerifiedFilterRaw)
    ? emailVerifiedFilterRaw
    : undefined;
  const createdAtFilter = getColumnFilterRangeParam(url, "createdAt");

  const maybeColumnFilters: ({ id: string; value: unknown } | undefined)[] = [
    nameFilter ? { id: "name", value: nameFilter } : undefined,
    emailFilter ? { id: "email", value: emailFilter } : undefined,
    rolesFilter?.length ? { id: "roles", value: rolesFilter } : undefined,
    // Always present — "active" is a real default, not an unset state (see
    // STATUS_FILTER_VALUES above), so the client's Status control should
    // always show it as explicitly selected rather than blank.
    { id: "status", value: statusFilter },
    emailVerifiedFilter
      ? { id: "emailVerified", value: emailVerifiedFilter }
      : undefined,
    createdAtFilter ? { id: "createdAt", value: createdAtFilter } : undefined,
  ];
  const columnFilters = maybeColumnFilters.filter(
    (f): f is { id: string; value: unknown } => f !== undefined,
  );

  const whereCondition = and(
    nameFilter ? ilike(user.name, `%${nameFilter}%`) : undefined,
    emailFilter ? ilike(user.email, `%${emailFilter}%`) : undefined,
    rolesFilter?.length ? userHasAnyRoleCondition(db, rolesFilter) : undefined,
    // `banned` isn't NOT NULL — better-auth's admin plugin only sets it once
    // an account is actually banned, so "Active" needs to match both
    // `false` and never-set (`null`), not just `false`.
    statusFilter === "deactivated"
      ? eq(user.banned, true)
      : statusFilter === "active"
        ? or(eq(user.banned, false), isNull(user.banned))
        : undefined,
    emailVerifiedFilter
      ? eq(
          user.emailVerified,
          EMAIL_VERIFIED_FILTER_VALUES[emailVerifiedFilter],
        )
      : undefined,
    // Bounds are UTC calendar-day edges — good enough for an admin filter,
    // not trying to account for the viewer's own timezone.
    createdAtFilter?.from
      ? gte(user.createdAt, new Date(`${createdAtFilter.from}T00:00:00.000Z`))
      : undefined,
    createdAtFilter?.to
      ? lte(user.createdAt, new Date(`${createdAtFilter.to}T23:59:59.999Z`))
      : undefined,
  );

  // Total first, so a stale `?page=` from before a search/delete narrowed
  // the result set clamps to the last real page instead of coming back
  // empty.
  const totalCount = await countUsersWhere(db, whereCondition);
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const pageIndex = Math.min(
    Math.max(0, Number(url.searchParams.get("page")) || 0),
    pageCount - 1,
  );

  const sortColumnRef = SORTABLE_COLUMNS[sortColumn];
  // `user.id` is a secondary sort key purely for determinism: without one,
  // ties on the primary column (e.g. several accounts with the same
  // `createdAt` second) can put a row on two pages or on none, since
  // Postgres doesn't guarantee LIMIT/OFFSET order among equal rows.
  const orderBy =
    sortDir === "asc"
      ? [asc(sortColumnRef), asc(user.id)]
      : [desc(sortColumnRef), asc(user.id)];

  const users = await listUsersWithRolesWhere(db, whereCondition, orderBy, {
    limit: pageSize,
    offset: pageIndex * pageSize,
  });

  return {
    currentUserId,
    users: users.map(({ roles, ...u }) => ({
      ...u,
      roles: roles.map((r) => r.role),
    })),
    totalCount,
    sort: sortColumn,
    dir: sortDir,
    columnFilters,
    pageIndex,
    pageSize,
  };
}

export async function action({ context, request }: Route.ActionArgs) {
  const currentUserId = context.get(userContext)!.id;
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;
  // Never let a bulk action apply to the acting admin's own account, even if
  // it somehow ends up in the submitted set (checkbox is disabled for the
  // admin's own row, but the request body isn't trustworthy on its own).
  const ids = formData
    .getAll("userIds")
    .map(String)
    .filter((id) => id !== currentUserId);

  if (ids.length === 0) {
    throw new Response("Bad Request", { status: 400 });
  }

  switch (actionType) {
    case "bulkDeactivate": {
      const reason = (formData.get("reason") as string | null)?.trim() || null;
      await deactivateUsers(ids, reason);
      return { ok: true, action: "bulkDeactivate" as const, count: ids.length };
    }

    case "bulkReactivate": {
      await reactivateUsers(ids);
      return { ok: true, action: "bulkReactivate" as const, count: ids.length };
    }

    case "bulkDelete": {
      // One at a time so a row with FK-referencing data (e.g. registrations)
      // fails loudly for just that row instead of silently no-op'ing or
      // aborting the whole batch.
      let deleted = 0;
      let failed = 0;
      for (const id of ids) {
        try {
          await deleteUser(id);
          deleted++;
        } catch {
          failed++;
        }
      }
      return { ok: true, action: "bulkDelete" as const, deleted, failed };
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function AdminUsers({ loaderData }: Route.ComponentProps) {
  const {
    users,
    currentUserId,
    totalCount,
    sort,
    dir,
    columnFilters,
    pageIndex,
    pageSize,
  } = loaderData;
  const fetcher = useFetcher<typeof action>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<
    "bulkDeactivate" | "bulkReactivate" | "bulkDelete" | null
  >(null);
  const [deactivateReason, setDeactivateReason] = useState(
    "Suspected bot signup",
  );

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.display({
          id: "select",
          header: ({ table }) => {
            const selectableIds = table
              .getRowModel()
              .rows.map((row) => row.original.id)
              .filter((id) => id !== currentUserId);
            const allSelected =
              selectableIds.length > 0 &&
              selectableIds.every((id) => selected.has(id));
            return (
              <input
                type="checkbox"
                aria-label="Select all users"
                checked={allSelected}
                onChange={() =>
                  setSelected(allSelected ? new Set() : new Set(selectableIds))
                }
              />
            );
          },
          cell: ({ row }) =>
            row.original.id === currentUserId ? null : (
              <input
                type="checkbox"
                aria-label={`Select ${row.original.name}`}
                checked={selected.has(row.original.id)}
                onChange={() => toggleOne(row.original.id)}
              />
            ),
        }),
        columnHelper.accessor("name", {
          header: "Name",
          meta: { filter: { type: "text", placeholder: "Filter name…" } },
        }),
        columnHelper.accessor("email", {
          header: "Email",
          meta: { filter: { type: "text", placeholder: "Filter email…" } },
        }),
        columnHelper.accessor((row) => row.roles?.join(", ") || "—", {
          id: "roles",
          header: "Roles",
          // Not one of SORTABLE_COLUMNS — see the comment there.
          enableSorting: false,
          meta: {
            filter: {
              type: "multiSelect",
              options: ROLES.map((role) => ({ value: role, label: role })),
              label: "Filter roles",
            },
          },
        }),
        columnHelper.accessor(
          (row) => (row.banned ? "Deactivated" : "Active"),
          {
            id: "status",
            header: "Status",
            cell: ({ row, getValue }) =>
              row.original.banned ? (
                <span
                  className="font-bold text-red-600"
                  title={row.original.banReason ?? undefined}
                >
                  {getValue()}
                </span>
              ) : (
                getValue()
              ),
            meta: {
              filter: {
                type: "select",
                options: [
                  { value: "active", label: "Active" },
                  { value: "deactivated", label: "Deactivated" },
                  { value: "all", label: "All" },
                ],
                label: "Filter status",
                // "Active" is the default (see STATUS_FILTER_VALUES in the
                // loader) — there's no separate "unset" state to offer via
                // the built-in blank option, "all" is the explicit way to
                // ask for every account regardless of status.
                clearable: false,
              },
            },
          },
        ),
        columnHelper.accessor((row) => (row.emailVerified ? "Yes" : "No"), {
          id: "emailVerified",
          header: "Email Verified",
          meta: {
            filter: {
              type: "select",
              options: [
                { value: "yes", label: "Yes" },
                { value: "no", label: "No" },
              ],
              label: "Filter email verified",
            },
          },
        }),
        columnHelper.accessor("createdAt", {
          header: "Joined",
          cell: ({ getValue }) => new Date(getValue()).toLocaleDateString(),
          meta: { filter: { type: "dateRange" } },
        }),
        columnHelper.display({
          id: "actions",
          header: () => <span className="sr-only">Actions</span>,
          cell: ({ row }) => (
            <TextLink to={`/admin/users/${row.original.id}`} size="sm">
              Edit
            </TextLink>
          ),
        }),
      ]),
    [currentUserId, selected],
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
    data: users,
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

  function runBulkAction(
    actionType: "bulkDeactivate" | "bulkReactivate" | "bulkDelete",
  ) {
    const formData = new FormData();
    formData.set("_action", actionType);
    for (const id of selected) {
      formData.append("userIds", id);
    }
    if (actionType === "bulkDeactivate") {
      formData.set("reason", deactivateReason);
    }
    fetcher.submit(formData, { method: "post" });
    setSelected(new Set());
  }

  const selectedCount = selected.size;
  const resultMessage =
    fetcher.state === "idle" && fetcher.data?.ok
      ? fetcher.data.action === "bulkDelete"
        ? `Deleted ${fetcher.data.deleted} account${fetcher.data.deleted === 1 ? "" : "s"}.` +
          (fetcher.data.failed > 0
            ? ` ${fetcher.data.failed} could not be deleted (they likely have related records, e.g. registrations) — deactivate those instead.`
            : "")
        : fetcher.data.action === "bulkDeactivate"
          ? `Deactivated ${fetcher.data.count} account${fetcher.data.count === 1 ? "" : "s"}.`
          : `Reactivated ${fetcher.data.count} account${fetcher.data.count === 1 ? "" : "s"}.`
      : null;

  return (
    <div>
      <h2 className="font-serif text-2xl font-bold mb-6">Users</h2>

      {resultMessage && (
        <p className="mb-4 text-sm text-green-700">{resultMessage}</p>
      )}

      {selectedCount > 0 && (
        <div className="mb-4 flex items-center gap-3 border-2 border-black bg-gray-50 px-4 py-3">
          <span className="text-sm font-bold">{selectedCount} selected</span>
          <Button type="button" onClick={() => setConfirming("bulkDeactivate")}>
            Deactivate
          </Button>
          <Button type="button" onClick={() => setConfirming("bulkReactivate")}>
            Reactivate
          </Button>
          <Button
            type="button"
            className="bg-red-600 hover:bg-red-800"
            onClick={() => setConfirming("bulkDelete")}
          >
            Delete
          </Button>
        </div>
      )}

      <DataTable table={table} />
      <PaginationControls table={table} pageSizeOptions={PAGE_SIZE_OPTIONS} />

      <ConfirmDialog
        open={confirming === "bulkDeactivate"}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Deactivate selected accounts?"
        description={
          <>
            <span className="block mb-4">
              This signs out {selectedCount} account
              {selectedCount === 1 ? "" : "s"} and blocks them from signing back
              in. This can be undone with Reactivate.
            </span>
            <label
              className="block text-sm font-bold mb-1"
              htmlFor="deactivate-reason"
            >
              Reason
            </label>
            <textarea
              id="deactivate-reason"
              className="w-full border-2 border-black p-2 text-sm"
              rows={2}
              value={deactivateReason}
              onChange={(e) => setDeactivateReason(e.target.value)}
            />
          </>
        }
        confirmLabel="Deactivate"
        destructive
        onConfirm={async () => runBulkAction("bulkDeactivate")}
      />

      <ConfirmDialog
        open={confirming === "bulkReactivate"}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Reactivate selected accounts?"
        description={
          <>
            {selectedCount} account{selectedCount === 1 ? "" : "s"} will be able
            to sign in again.
          </>
        }
        confirmLabel="Reactivate"
        onConfirm={async () => runBulkAction("bulkReactivate")}
      />

      <ConfirmDialog
        open={confirming === "bulkDelete"}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Delete selected accounts?"
        description={
          <>
            This permanently deletes {selectedCount} account
            {selectedCount === 1 ? "" : "s"} and cannot be undone. Accounts with
            related records (e.g. registrations) will be skipped instead of
            deleted — deactivate those instead.
          </>
        }
        confirmLabel="Delete"
        destructive
        onConfirm={async () => runBulkAction("bulkDelete")}
      />
    </div>
  );
}
