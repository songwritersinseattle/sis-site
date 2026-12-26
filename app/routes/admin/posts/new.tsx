import { useMemo } from "react";
import { redirect } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import { assertCanAll, getAbility } from "~/lib/ability.server";
import { userContext } from "~/lib/auth-context";
import { isSlugTakenError } from "~/lib/contentAdmin.server";
import { readDbContext } from "~/lib/db-context";
import { formLevelError, formStateFromError } from "~/lib/formErrors";
import {
  createPost,
  getAuthorSummary,
  listTerms,
} from "~/lib/postAdmin.server";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import {
  POST_FORM_BOOLEANS,
  postFormOptions,
  postFormSchema,
} from "./postForm";
import { validatePostFormValues } from "./postValidation.server";
import { PostForm } from "./components/PostForm";
import { Route } from "./+types/new";

// The checks that need the parsed value (slug rules, the publish date) run in
// validatePostFormValues, as in the page admin.
const serverValidate = createServerValidate({
  ...postFormOptions,
  onServerValidate: () => undefined,
});

export async function loader({ context }: Route.LoaderArgs) {
  const editor = context.get(userContext)!;
  return {
    terms: await listTerms(context.get(readDbContext)),
    // A new post is the editor's own, unless they pick someone else.
    author: {
      id: editor.id,
      name: editor.name,
      email: editor.email,
      image: editor.image ?? null,
    },
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  assertCanAll(await getAbility(context), "create", "Post");

  const formData = await request.formData();
  if (formData.get("_action") !== "createPost") {
    throw new Response("Bad Request", { status: 400 });
  }

  let parsedData;
  try {
    parsedData = postFormSchema.parse(
      await serverValidate(formData, { booleans: POST_FORM_BOOLEANS }),
    );
  } catch (e) {
    return { formState: formStateFromError(e) };
  }

  const author = parsedData.authorUserId
    ? await getAuthorSummary(
        context.get(readDbContext),
        parsedData.authorUserId,
      )
    : undefined;
  if (parsedData.authorUserId && !author) {
    return formLevelError("That author doesn't have an account any more.");
  }

  const result = validatePostFormValues(parsedData, {
    authorAccountName: author?.name,
  });
  if ("error" in result) return formLevelError(result.error);

  try {
    const post = await createPost(result.data, context.get(userContext)!.id);
    return redirect(`/admin/cms/posts/${post.id}`);
  } catch (e) {
    if (isSlugTakenError(e, "posts")) {
      return formLevelError(
        `A post at /posts/${result.data.slug} already exists.`,
      );
    }
    throw e;
  }
}

export default function AdminPostNew({ loaderData }: Route.ComponentProps) {
  const { terms, author } = loaderData;
  // Stable between renders: the form re-reads its initial values whenever
  // they change identity, which would throw away what is being typed.
  const initialValues = useMemo(
    () => ({ ...postFormOptions.defaultValues, authorUserId: author.id }),
    [author.id],
  );
  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Posts", to: "/admin/cms/posts" },
          { label: "New post" },
        ]}
      />
      <h2 className="font-serif text-2xl font-bold">New post</h2>
      <PostForm
        actionName="createPost"
        submitLabel="Create"
        initialValues={initialValues}
        editorMode="wysiwyg"
        terms={terms}
        initialAuthor={author}
      />
    </div>
  );
}
