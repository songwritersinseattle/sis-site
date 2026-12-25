import { formOptions } from "@tanstack/react-form";
import z from "zod";
import { NAVIGATION_AUDIENCES, NAVIGATION_ITEM_KINDS } from "~/lib/db/schema";

/**
 * What the form for one menu item edits, as strings the browser can send.
 * `kind` is chosen when an item is added and only shown afterwards. `target`
 * says whether a link goes to a page (`pageId`) or to an address (`path`);
 * the one it doesn't use is ignored. `parentId` is the submenu the item is in,
 * "" for the top level. Which fields count depends on the kind: see
 * validateNavigationItem.
 */
export const navigationItemFormSchema = z.object({
  kind: z.enum(NAVIGATION_ITEM_KINDS),
  label: z.string(),
  target: z.enum(["page", "path"]),
  pageId: z.string(),
  path: z.string(),
  audience: z.enum(NAVIGATION_AUDIENCES),
  /** A name from NAVIGATION_ICON_NAMES, or "" for none. */
  icon: z.string(),
  highlight: z.boolean(),
  parentId: z.string(),
});

export const navigationItemFormOptions = formOptions({
  defaultValues: {
    kind: "link",
    label: "",
    target: "page",
    pageId: "",
    path: "",
    audience: "everyone",
    icon: "",
    highlight: false,
    parentId: "",
  } as z.infer<typeof navigationItemFormSchema>,
});

export const NAVIGATION_FORM_BOOLEANS = ["highlight"];
