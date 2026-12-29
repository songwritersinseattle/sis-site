import { attachBlob, createDirectUpload } from "~/lib/attachments.server";
import { CMS_FILE_LIBRARY } from "~/lib/attachments";
import { userContext } from "~/lib/auth-context";
import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { requireContentEditor } from "~/lib/contentUploads.server";
import { Route } from "./+types/content-files";

export const middleware = [requireAuthMiddleware];

/**
 * Both steps of a file upload from the page or post editor, for people who edit
 * them (/api/direct-uploads takes only images, from any member). Sent a file's
 * name, type and size, it starts the upload; sent the uploaded blob's id, it
 * attaches it to the CMS file library and answers with the URL to link to.
 */
export async function action({ request, context }: Route.ActionArgs) {
  await requireContentEditor(context);
  const viewer = context.get(userContext)!;
  const { blobId, filename, contentType, byteSize } = await request.json();

  if (blobId !== undefined) {
    if (!Number.isInteger(blobId)) {
      return Response.json({ error: "Invalid upload" }, { status: 400 });
    }
    const attached = await attachBlob({
      ...CMS_FILE_LIBRARY,
      blobId,
      actorId: viewer.id,
    });
    if ("error" in attached) {
      return Response.json({ error: attached.error }, { status: 400 });
    }
    return Response.json({ url: attached.attachment.url });
  }

  if (typeof filename !== "string" || typeof contentType !== "string") {
    return Response.json({ error: "Invalid upload" }, { status: 400 });
  }
  const result = await createDirectUpload({
    filename,
    contentType,
    byteSize,
    createdById: viewer.id,
    // Saved under its own name (the stored key is random), and never rendered
    // by the browser, whatever its type
    download: true,
  });
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: 400 });
  }
  return Response.json(result);
}
