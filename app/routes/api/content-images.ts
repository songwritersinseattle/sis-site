import { attachBlob } from "~/lib/attachments.server";
import { CMS_IMAGE_LIBRARY } from "~/lib/attachments";
import { userContext } from "~/lib/auth-context";
import { requireContentEditor } from "~/lib/contentUploads.server";
import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { Route } from "./+types/content-images";

export const middleware = [requireAuthMiddleware];

/**
 * Step two of an image upload from the page or post editor (step one is
 * /api/direct-uploads): attaches the uploaded blob to the CMS image library and
 * answers with the URL to put in the body. It is attached right away, not when
 * the page is saved, so a new page can use it and the unattached-blob sweep
 * never takes an image a body links to.
 */
export async function action({ request, context }: Route.ActionArgs) {
  await requireContentEditor(context);

  const { blobId } = await request.json();
  if (!Number.isInteger(blobId)) {
    return Response.json({ error: "Invalid upload" }, { status: 400 });
  }
  const result = await attachBlob({
    ...CMS_IMAGE_LIBRARY,
    blobId,
    actorId: context.get(userContext)!.id,
  });
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: 400 });
  }
  return Response.json({ url: result.attachment.url });
}
