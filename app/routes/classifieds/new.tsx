import { redirect } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { isUserRestricted } from "~/lib/userRestrictions.server";
import { CLASSIFIEDS_SUSPENDED_MESSAGE } from "~/lib/classifieds";
import {
  classifiedCategoryExists,
  createClassifiedAd,
  listClassifiedCategoryOptions,
} from "~/lib/classifieds.server";
import { formStateFromError } from "~/lib/formErrors";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { Heading1 } from "~/components/ui/Typography";
import {
  classifiedAdFormError,
  classifiedAdFormOptions,
  classifiedAdFormSchema,
  validateClassifiedAdFormValues,
} from "./classifiedAdForm";
import { ClassifiedAdForm } from "./components/ClassifiedAdForm";
import { Route } from "./+types/new";

export const middleware = [requireAuthMiddleware];

export function meta(_args: Route.MetaArgs) {
  return [
    { title: "Post a classified ad – Songwriters in Seattle" },
    { name: "robots", content: "noindex" },
  ];
}

export async function loader({ context }: Route.LoaderArgs) {
  const viewer = context.get(userContext)!;
  const db = context.get(readDbContext);
  return {
    categories: await listClassifiedCategoryOptions(db),
    postingSuspended: await isUserRestricted(viewer.id, "classifieds"),
  };
}

// Field checks run after zod parsing, in validateClassifiedAdFormValues.
const serverValidate = createServerValidate({
  ...classifiedAdFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, context }: Route.ActionArgs) {
  const viewer = context.get(userContext)!;
  const formData = await request.formData();
  if (formData.get("_action") !== "createAd") {
    throw new Response("Bad Request", { status: 400 });
  }
  // The page doesn't show the form to a suspended member, so this only
  // catches a stale tab or a hand-made request.
  if (await isUserRestricted(viewer.id, "classifieds")) {
    throw new Response(CLASSIFIEDS_SUSPENDED_MESSAGE, { status: 403 });
  }

  let parsedData;
  try {
    parsedData = classifiedAdFormSchema.parse(await serverValidate(formData));
  } catch (e) {
    return { formState: formStateFromError(e) };
  }
  const result = validateClassifiedAdFormValues(parsedData);
  if ("error" in result) return classifiedAdFormError(result.error);
  if (!(await classifiedCategoryExists(result.data.categoryId))) {
    return classifiedAdFormError("That category no longer exists");
  }

  const ad = await createClassifiedAd(viewer.id, result.data);
  return redirect(`/classifieds/${ad.id}/edit`);
}

export default function NewClassifiedAd({ loaderData }: Route.ComponentProps) {
  const { categories, postingSuspended } = loaderData;

  return (
    <>
      <Breadcrumbs
        className="mb-4"
        items={[
          { label: "Classifieds", to: "/classifieds" },
          { label: "Post an ad" },
        ]}
      />
      <Heading1 className="mb-4">Post a classified ad</Heading1>
      {postingSuspended ? (
        <p className="text-red-600">{CLASSIFIEDS_SUSPENDED_MESSAGE}</p>
      ) : categories.length === 0 ? (
        <p className="text-gray-600">
          Classified ads aren&rsquo;t open for posting yet. Check back soon!
        </p>
      ) : (
        <div className="space-y-3">
          <ClassifiedAdForm
            actionName="createAd"
            submitLabel="Post ad"
            categories={categories}
            initialValues={classifiedAdFormOptions.defaultValues}
          />
          <p className="text-sm text-gray-600">
            You can add photos once you&rsquo;ve posted.
          </p>
        </div>
      )}
    </>
  );
}
