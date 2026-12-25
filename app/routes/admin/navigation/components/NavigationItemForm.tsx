import { useStore } from "@tanstack/react-form";
import type z from "zod";
import { FormErrors } from "~/components/forms/FormErrors";
import { Box } from "~/components/ui/Box";
import type { NavigationItemKind } from "~/lib/db/schema";
import { useAppForm } from "~/lib/form-contexts";
import { NAVIGATION_ICON_NAMES } from "~/lib/navigation";
import { useFormFetcher } from "~/lib/useFormFetcher";
import {
  navigationItemFormOptions,
  navigationItemFormSchema,
} from "../navigationItemForm";

export const KIND_LABELS: Record<NavigationItemKind, string> = {
  link: "Link",
  submenu: "Submenu",
  heading: "Heading",
  divider: "Divider",
};

type Props = {
  actionName: "createItem" | "updateItem";
  submitLabel: string;
  initialValues: z.infer<typeof navigationItemFormSchema>;
  /** Every page, for a link to pick from. */
  pages: { id: number; title: string; published: boolean }[];
  /** Editing a link: the submenus it can be moved to. */
  submenus?: { id: number; label: string }[];
};

/**
 * The fields one menu item has depend on its kind: a divider is only a line,
 * a heading and a submenu have a label, and a link goes to a page or an
 * address and can carry an icon and be highlighted. So only those are shown.
 * When adding, `initialValues.parentId` says where the item goes, which
 * decides the kinds on offer: the top level has links and submenus, and a
 * submenu has links, headings and dividers.
 */
export function NavigationItemForm({
  actionName,
  submitLabel,
  initialValues,
  pages,
  submenus,
}: Props) {
  const { fetcher, errors, saved } = useFormFetcher();
  const isUpdate = actionName === "updateItem";

  const form = useAppForm({
    ...navigationItemFormOptions,
    defaultValues: initialValues,
    onSubmit: ({ value }) =>
      fetcher.submit(
        { ...navigationItemFormSchema.encode(value), _action: actionName },
        { method: "post" },
      ),
  });

  const kind = useStore(form.store, (s) => s.values.kind);
  const target = useStore(form.store, (s) => s.values.target);
  const insideSubmenu = initialValues.parentId !== "";
  const kinds: NavigationItemKind[] = insideSubmenu
    ? ["link", "heading", "divider"]
    : ["link", "submenu"];

  return (
    <Box>
      <form.AppForm>
        <form.Form className="space-y-4" noValidate>
          {isUpdate ? (
            <p className="text-sm text-gray-600">{KIND_LABELS[kind]}</p>
          ) : (
            <form.AppField
              name="kind"
              children={(field) => (
                <field.SelectField
                  label="Kind"
                  options={kinds.map((k) => ({
                    value: k,
                    label: KIND_LABELS[k],
                  }))}
                />
              )}
            />
          )}

          {kind !== "divider" && (
            <form.AppField
              name="label"
              children={(field) => (
                <field.TextField
                  label="Label"
                  required={kind !== "link"}
                  helpText={
                    kind === "link" && target === "page"
                      ? "The text shown. Leave blank to show the page's title."
                      : "The text shown in the menu."
                  }
                />
              )}
            />
          )}

          {kind === "link" && (
            <>
              <form.AppField
                name="target"
                children={(field) => (
                  <field.SelectField
                    label="Goes to"
                    options={[
                      { value: "page", label: "A page on this site" },
                      { value: "path", label: "A path or address" },
                    ]}
                  />
                )}
              />
              {target === "page" ? (
                <form.AppField
                  name="pageId"
                  children={(field) => (
                    <field.SelectField
                      label="Page"
                      helpText="A link to a page that isn't published is left out of the menu until it is."
                      options={[
                        { value: "", label: "Choose a page…" },
                        ...pages.map((page) => ({
                          value: String(page.id),
                          label: page.published
                            ? page.title
                            : `${page.title} (not published)`,
                        })),
                      ]}
                    />
                  )}
                />
              ) : (
                <form.AppField
                  name="path"
                  children={(field) => (
                    <field.TextField
                      label="Path or address"
                      helpText="A page of the site, like /events/upcoming, or an address, like https://www.instagram.com/sis_songwriters/."
                    />
                  )}
                />
              )}
            </>
          )}

          {(kind === "link" || kind === "submenu") && (
            <form.AppField
              name="audience"
              children={(field) => (
                <field.SelectField
                  label="Shown to"
                  options={[
                    { value: "everyone", label: "Everyone" },
                    { value: "members", label: "Signed-in members" },
                  ]}
                />
              )}
            />
          )}

          {kind === "link" && (
            <>
              <form.AppField
                name="icon"
                children={(field) => (
                  <field.SelectField
                    label="Icon"
                    options={[
                      { value: "", label: "None" },
                      ...NAVIGATION_ICON_NAMES.map((name) => ({
                        value: name,
                        label: name,
                      })),
                    ]}
                  />
                )}
              />
              <form.AppField
                name="highlight"
                children={(field) => (
                  <field.CheckboxField label="Highlight it (bold, in the brand colour)" />
                )}
              />
            </>
          )}

          {isUpdate && kind === "link" && submenus && (
            <form.AppField
              name="parentId"
              children={(field) => (
                <field.SelectField
                  label="In"
                  helpText="Moving a link puts it at the end of its new place."
                  options={[
                    { value: "", label: "The top level of the menu" },
                    ...submenus.map((submenu) => ({
                      value: String(submenu.id),
                      label: submenu.label,
                    })),
                  ]}
                />
              )}
            />
          )}

          <FormErrors errors={errors} />
          {saved && isUpdate && (
            <span className="text-green-700 text-sm">Saved!</span>
          )}
          <form.SubmitButton>{submitLabel}</form.SubmitButton>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}
