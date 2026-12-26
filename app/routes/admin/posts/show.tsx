import { createServerValidate } from "@tanstack/react-form-remix";
import { assertCanOne, getAbility } from "~/lib/ability.server";
import { userContext } from "~/lib/auth-context";
import { isSlugTakenError } from "~/lib/contentAdmin.server";
import { readDbContext } from "~/lib/db-context";
import { formLevelError, formStateFromError } from "~/lib/formErrors";
import { markdownEditorMode } from "~/lib/markdownEditorMode.server";
import { postDateInputValue } from "~/lib/postDate";
import {
  findLinksToPost,
  getAuthorSummary,
  getPost,
  getPostTermIds,
  listTerms,
  updatePost,
} from "~/lib/postAdmin.server";
import { renderPostBody } from "~/lib/posts.server";
import { PostContent } from "~/components/PostContent";
import { Box } from "~/components/ui/Box";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { TextLink } from "~/components/ui/TextLink";
import {
  POST_FORM_BOOLEANS,
  formatTermIds,
  postFormOptions,
  postFormSchema,
} from "./postForm";
import { validatePostFormValues } from "./postValidation.server";
import { PostForm } from "./components/PostForm";
import { Route } from "./+types/show";

async function loadPost(
  context: Route.LoaderArgs["context"],
  postIdParam: string | undefined,
) {
  const postId = Number(postIdParam);
  if (!Number.isInteger(postId))
    throw new Response("Not Found", { status: 404 });
  const post = await getPost(context.get(readDbContext), postId);
  if (!post) throw new Response("Not Found", { status: 404 });
  return post;
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const post = await loadPost(context, params.postId);
  assertCanOne(await getAbility(context), "update", "Post", post);
  const db = context.get(readDbContext);

  return {
    initialValues: {
      slug: post.slug,
      title: post.title,
      body: post.body,
      published: post.publishedAt !== null,
      publishedOn: post.publishedAt ? postDateInputValue(post.publishedAt) : "",
      authorUserId: post.authorUserId,
      authorName: post.authorName ?? "",
      termIds: formatTermIds(await getPostTermIds(db, post.id)),
    },
    terms: await listTerms(db),
    initialAuthor: post.authorUserId
      ? ((await getAuthorSummary(db, post.authorUserId)) ?? null)
      : null,
    // Who links to the current address, for the warning shown if the slug is
    // edited.
    linkers: await findLinksToPost(db, post.slug, post.id),
    // Rich text only for a body it can write back unchanged.
    editorMode: markdownEditorMode(post.body),
    // The saved post as visitors will see it, a draft included.
    preview: {
      title: post.title,
      publishedAt: post.publishedAt,
      authorName: post.authorName,
      authorLogin: post.legacyAuthorLogin,
      html: renderPostBody(post.body),
    },
  };
}

const serverValidate = createServerValidate({
  ...postFormOptions,
  onServerValidate: () => undefined,
});

export async function action({ request, params, context }: Route.ActionArgs) {
  const post = await loadPost(context, params.postId);
  assertCanOne(await getAbility(context), "update", "Post", post);

  const formData = await request.formData();
  if (formData.get("_action") !== "updatePost") {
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
    currentSlug: post.slug,
    authorAccountName: author?.name,
  });
  if ("error" in result) return formLevelError(result.error);

  try {
    await updatePost(post.id, result.data, context.get(userContext)!.id);
    return { ok: true };
  } catch (e) {
    if (isSlugTakenError(e, "posts")) {
      return formLevelError(
        `A post at /posts/${result.data.slug} already exists.`,
      );
    }
    throw e;
  }
}

export default function AdminPostShow({
  loaderData,
  params,
}: Route.ComponentProps) {
  const { initialValues, terms, initialAuthor, linkers, editorMode, preview } =
    loaderData;

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Posts", to: "/admin/cms/posts" },
          { label: initialValues.title },
        ]}
      />

      <div>
        <h2 className="font-serif text-2xl font-bold">{initialValues.title}</h2>
        <p className="text-sm text-gray-500 mt-1">
          /posts/{initialValues.slug} ·{" "}
          {initialValues.published ? (
            <>
              Published ·{" "}
              <TextLink to={`/posts/${initialValues.slug}`}>
                View the post
              </TextLink>
            </>
          ) : (
            "Draft: only editors can see it, in the preview below."
          )}{" "}
          ·{" "}
          <TextLink to={`/admin/cms/posts/${params.postId}/history`}>
            History
          </TextLink>
        </p>
      </div>

      <PostForm
        actionName="updatePost"
        submitLabel="Save"
        initialValues={initialValues}
        editorMode={editorMode}
        terms={terms}
        initialAuthor={initialAuthor}
        savedSlug={initialValues.slug}
        linkers={linkers}
      />

      <div>
        <h3 className="font-bold text-lg mb-1">Preview</h3>
        <p className="text-sm text-gray-500 mb-4">
          The saved post, as visitors see it. Save to update it.
        </p>
        <Box>
          <PostContent post={preview} />
        </Box>
      </div>
    </div>
  );
}
