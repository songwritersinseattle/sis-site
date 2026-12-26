import { createServerValidate } from "@tanstack/react-form-remix";
import { assertCanOne, getAbility } from "~/lib/ability.server";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { formLevelError, formStateFromError } from "~/lib/formErrors";
import { findLinksToSlug, getPage, updatePage } from "~/lib/pageAdmin.server";
import { renderPage } from "~/lib/pages.server";
import { isReservedSlug } from "~/lib/reservedSlugs";
import { PageContent } from "~/components/PageContent";
import { Box } from "~/components/ui/Box";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { TextLink } from "~/components/ui/TextLink";
import {
  PAGE_FORM_BOOLEANS,
  pageFormOptions,
  pageFormSchema,
} from "./pageForm";
import { isSlugTakenError } from "~/lib/contentAdmin.server";
import { markdownEditorMode } from "~/lib/markdownEditorMode.server";
import { validatePageFormValues } from "./pageValidation.server";
import { PageForm } from "./components/PageForm";
import { Route } from "./+types/show";

async function loadPage(
  context: Route.LoaderArgs["context"],
  pageIdParam: string | undefined,
) {
  const pageId = Number(pageIdParam);
  if (!Number.isInteger(pageId))
    throw new Response("Not Found", { status: 404 });
  const page = await getPage(context.get(readDbContext), pageId);
  if (!page) throw new Response("Not Found", { status: 404 });
  return page;
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const page = await loadPage(context, params.pageId);
  assertCanOne(await getAbility(context), "update", "Page", page);

  return {
    initialValues: {
      slug: page.slug,
      title: page.title,
      body: page.body,
      published: page.published,
      showTableOfContents: page.showTableOfContents,
    },
    // Who links to the current address, for the warning shown if the slug is
    // edited. Menu entries link by id, so they aren't in it.
    linkers: await findLinksToSlug(
      context.get(readDbContext),
      page.slug,
      page.id,
    ),
    // Rich text only for a body it can write back unchanged.
    editorMode: markdownEditorMode(page.body),
    // The saved page as visitors will see it, drafts included.
    preview: renderPage(page),
    // The site itself serves this address, so the page can never be reached.
    addressIsReserved: isReservedSlug(page.slug),
  };
}

const serverValidate = createServerValidate({
  ...pageFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, params, context }: Route.ActionArgs) {
  const page = await loadPage(context, params.pageId);
  assertCanOne(await getAbility(context), "update", "Page", page);

  const formData = await request.formData();
  if (formData.get("_action") !== "updatePage") {
    throw new Response("Bad Request", { status: 400 });
  }

  let parsedData;
  try {
    parsedData = pageFormSchema.parse(
      await serverValidate(formData, { booleans: PAGE_FORM_BOOLEANS }),
    );
  } catch (e) {
    return { formState: formStateFromError(e) };
  }
  const result = validatePageFormValues(parsedData, page.slug);
  if ("error" in result) return formLevelError(result.error);

  try {
    await updatePage(page.id, result.data, context.get(userContext)!.id);
    return { ok: true };
  } catch (e) {
    if (isSlugTakenError(e)) {
      return formLevelError(`A page at /${result.data.slug} already exists.`);
    }
    throw e;
  }
}

export default function AdminPageShow({
  loaderData,
  params,
}: Route.ComponentProps) {
  const { initialValues, linkers, preview, addressIsReserved, editorMode } =
    loaderData;

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Pages", to: "/admin/cms/pages" },
          { label: initialValues.title },
        ]}
      />

      <div>
        <h2 className="font-serif text-2xl font-bold">{initialValues.title}</h2>
        <p className="text-sm text-gray-500 mt-1">
          /{initialValues.slug} ·{" "}
          {initialValues.published ? (
            <>
              Published ·{" "}
              <TextLink to={`/${initialValues.slug}`}>View the page</TextLink>
            </>
          ) : (
            "Draft: only editors can see it, in the preview below."
          )}{" "}
          ·{" "}
          <TextLink to={`/admin/cms/pages/${params.pageId}/history`}>
            History
          </TextLink>
        </p>
        {addressIsReserved && (
          <p role="alert" className="text-sm text-red-600 mt-1">
            The site already uses /{initialValues.slug}, so visitors can never
            reach this page. Give it another slug to publish it.
          </p>
        )}
      </div>

      <PageForm
        actionName="updatePage"
        submitLabel="Save"
        initialValues={initialValues}
        savedSlug={initialValues.slug}
        linkers={linkers}
        editorMode={editorMode}
      />

      <div>
        <h3 className="font-bold text-lg mb-1">Preview</h3>
        <p className="text-sm text-gray-500 mb-4">
          The saved page, as visitors see it. Save to update it.
        </p>
        <Box>
          <PageContent page={preview} />
        </Box>
      </div>
    </div>
  );
}
