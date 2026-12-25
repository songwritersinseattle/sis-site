import type z from "zod";
import type { ReadDb } from "~/lib/db-context";
import type { NavigationItemKind } from "~/lib/db/schema";
import { isNavigationIconName } from "~/lib/navigation";
import {
  getNavigationItem,
  type NavigationItemValues,
} from "~/lib/navigationAdmin.server";
import type { navigationItemFormSchema } from "./navigationItemForm";

/** A path on this site ("/events"), or an address ("https://…"). */
const PATH_PATTERN = /^(\/(?!\/)|https?:\/\/)\S*$/;

/**
 * Shared by the create (new.tsx) and edit (show.tsx) actions: turns the
 * form's strings into what the table stores, keeping only the fields the
 * item's kind has (a divider has no label, only a link has an icon, and so
 * on), and checks where the item may sit: the menu is two levels, so a
 * submenu goes at the top and headings and dividers go inside one.
 *
 * `kind` is the item's real kind, not the form's (it can't be changed after
 * the item is made), and `parentId` is a submenu's id that the action has
 * already checked exists, or null for the top level.
 */
export function validateNavigationItem(
  value: z.infer<typeof navigationItemFormSchema>,
  { kind, parentId }: { kind: NavigationItemKind; parentId: number | null },
): { data: NavigationItemValues } | { error: string } {
  if (kind === "submenu" && parentId !== null) {
    return { error: "A submenu can't go inside another submenu" };
  }
  if ((kind === "heading" || kind === "divider") && parentId === null) {
    return { error: "Headings and dividers go inside a submenu" };
  }

  const label = value.label.trim();
  const base = {
    kind,
    parentId,
    label: null,
    pageId: null,
    path: null,
    audience: "everyone" as const,
    icon: null,
    highlight: false,
  };

  if (kind === "divider") return { data: base };

  if (kind === "heading" || kind === "submenu") {
    if (!label) return { error: "Label is required" };
    return {
      data: {
        ...base,
        label,
        audience: kind === "submenu" ? value.audience : "everyone",
      },
    };
  }

  const icon = value.icon.trim();
  if (icon && !isNavigationIconName(icon)) {
    return { error: "That icon isn't one the menu has" };
  }
  const decoration = {
    audience: value.audience,
    icon: icon || null,
    highlight: value.highlight,
  };

  if (value.target === "page") {
    const pageId = Number(value.pageId);
    if (!value.pageId || !Number.isInteger(pageId) || pageId <= 0) {
      return { error: "Pick the page to link to" };
    }
    return {
      data: { ...base, ...decoration, label: label || null, pageId },
    };
  }

  const path = value.path.trim();
  if (!path) return { error: "Path or address is required" };
  if (!PATH_PATTERN.test(path)) {
    return {
      error:
        "A path starts with a slash, like /events, and an address with https://",
    };
  }
  if (!label) return { error: "Label is required for a link to an address" };
  return { data: { ...base, ...decoration, label, path } };
}

/**
 * The submenu a form's `parentId` names, as an id, or null for the top level
 * (""). A number that isn't a submenu, or isn't there, is an error: the
 * submenu may have been deleted since the form was opened.
 */
export async function resolveSubmenuId(
  dbOrTx: ReadDb,
  raw: string,
): Promise<{ parentId: number | null } | { error: string }> {
  if (raw === "") return { parentId: null };
  const id = Number(raw);
  const parent = Number.isInteger(id)
    ? await getNavigationItem(dbOrTx, id)
    : undefined;
  if (!parent || parent.kind !== "submenu") {
    return { error: "That submenu doesn't exist any more." };
  }
  return { parentId: parent.id };
}
