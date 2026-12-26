import { useState } from "react";
import { useFetcher } from "react-router";
import { assertCanOne, getAbility } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import {
  deleteNavigationItem,
  getNavigationItem,
  getNavigationTree,
  moveNavigationItem,
  type NavigationAdminItem,
} from "~/lib/navigationAdmin.server";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextLink } from "~/components/ui/TextLink";
import { KIND_LABELS } from "./components/NavigationItemForm";
import { Route } from "./+types/index";

export async function loader({ context }: Route.LoaderArgs) {
  return { items: await getNavigationTree(context.get(readDbContext)) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const formData = await request.formData();
  const actionType = formData.get("_action") as string;
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) {
    throw new Response("Bad Request", { status: 400 });
  }

  switch (actionType) {
    case "moveItem": {
      const direction = formData.get("direction");
      if (direction !== "up" && direction !== "down") {
        throw new Response("Bad Request", { status: 400 });
      }
      const item = await getNavigationItem(context.get(readDbContext), id);
      if (!item) throw new Response("Not Found", { status: 404 });
      assertCanOne(await getAbility(context), "update", "NavigationItem", item);

      await moveNavigationItem(id, direction);
      return { ok: true };
    }
    case "deleteItem": {
      const item = await getNavigationItem(context.get(readDbContext), id);
      if (!item) throw new Response("Not Found", { status: 404 });
      assertCanOne(await getAbility(context), "delete", "NavigationItem", item);

      await deleteNavigationItem(id);
      return { ok: true };
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

/** What the menu shows for an item, for the list. */
function itemName(item: NavigationAdminItem): string {
  if (item.kind === "divider") return "Divider";
  return item.label ?? item.page?.title ?? "(untitled)";
}

function itemDetails(item: NavigationAdminItem): string[] {
  const details: string[] = [KIND_LABELS[item.kind]];
  if (item.kind === "link") {
    details.push(
      item.page
        ? `page /${item.page.slug}${item.page.published ? "" : " (not published, so left out of the menu)"}`
        : (item.path ?? ""),
    );
  }
  if (item.audience === "members") details.push("members only");
  if (item.highlight) details.push("highlighted");
  if (item.icon) details.push(`${item.icon} icon`);
  return details;
}

type RowProps = {
  item: NavigationAdminItem;
  first: boolean;
  last: boolean;
  nested?: boolean;
  onMove: (item: NavigationAdminItem, direction: "up" | "down") => void;
  onDelete: (item: NavigationAdminItem) => void;
};

function ItemRow({ item, first, last, nested, onMove, onDelete }: RowProps) {
  const name = itemName(item);
  return (
    <li className={nested ? "ml-8" : undefined}>
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 py-2">
        <div className="min-w-0 flex-1">
          <TextLink to={`/admin/cms/navigation/${item.id}`}>{name}</TextLink>
          <div className="text-sm text-gray-600">
            {itemDetails(item).join(" · ")}
          </div>
        </div>
        <Button
          type="button"
          className="text-sm"
          disabled={first}
          aria-label={`Move ${name} up`}
          onClick={() => onMove(item, "up")}
        >
          Up
        </Button>
        <Button
          type="button"
          className="text-sm"
          disabled={last}
          aria-label={`Move ${name} down`}
          onClick={() => onMove(item, "down")}
        >
          Down
        </Button>
        <Button
          type="button"
          className="text-sm bg-red-600 hover:bg-red-800"
          aria-label={`Delete ${name}`}
          onClick={() => onDelete(item)}
        >
          Delete
        </Button>
      </div>
      {item.kind === "submenu" && (
        <>
          <ul>
            {item.children.map((child, index) => (
              <ItemRow
                key={child.id}
                item={child}
                first={index === 0}
                last={index === item.children.length - 1}
                nested
                onMove={onMove}
                onDelete={onDelete}
              />
            ))}
          </ul>
          <div className="ml-8 py-2 text-sm">
            <TextLink to={`/admin/cms/navigation/new?parent=${item.id}`}>
              Add to {name}
            </TextLink>
          </div>
        </>
      )}
    </li>
  );
}

function deleteDescription(item: NavigationAdminItem | null) {
  if (!item) return null;
  const name = itemName(item);
  const inside = item.children.length;
  return (
    <>
      Are you sure you want to remove <strong>{name}</strong> from the menu?
      {inside > 0 &&
        ` Its ${inside === 1 ? "entry" : `${inside} entries`} will go with it.`}{" "}
      {item.kind === "link" && item.page
        ? "The page itself is kept."
        : "This can't be undone."}
    </>
  );
}

export default function AdminNavigation({ loaderData }: Route.ComponentProps) {
  const { items } = loaderData;
  const [deleteTarget, setDeleteTarget] = useState<NavigationAdminItem | null>(
    null,
  );
  const fetcher = useFetcher<typeof action>();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-serif text-2xl font-bold">Navigation</h2>
        <TextLink to="/admin/cms/navigation/new">Add to the menu</TextLink>
      </div>
      <p className="text-sm text-gray-600">
        The site menu, as the bar at the top shows it. Items appear there as
        soon as they're saved.
      </p>

      {items.length === 0 ? (
        <p className="text-gray-600">The menu is empty.</p>
      ) : (
        <ul>
          {items.map((item, index) => (
            <ItemRow
              key={item.id}
              item={item}
              first={index === 0}
              last={index === items.length - 1}
              onMove={(moved, direction) =>
                fetcher.submit(
                  { _action: "moveItem", id: String(moved.id), direction },
                  { method: "post" },
                )
              }
              onDelete={setDeleteTarget}
            />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Remove from the menu?"
        description={deleteDescription(deleteTarget)}
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          await fetcher.submit(
            { _action: "deleteItem", id: String(deleteTarget!.id) },
            { method: "post" },
          );
        }}
      />
    </div>
  );
}
