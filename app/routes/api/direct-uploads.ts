import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { userContext } from "~/lib/auth-context";
import {
  DIRECT_UPLOAD_MAX_BYTES,
  IMAGE_CONTENT_TYPES,
  describeBytes,
} from "~/lib/attachments";
import { createDirectUpload } from "~/lib/attachments.server";
import { Route } from "./+types/direct-uploads";

// authMiddleware already ran as part of root.tsx's middleware chain. Any
// signed-in member can start an upload; what it may then be attached to, and
// by whom, is decided when it's attached (attachBlob).
export const middleware = [requireAuthMiddleware];

/**
 * Step one of a direct upload: the browser says what it's about to send, gets
 * back a blob id and a URL to PUT the file to, then (once it's uploaded)
 * submits the blob id to whatever form attaches it.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const viewer = context.get(userContext)!;
  const { filename, contentType, byteSize } = await request.json();

  if (typeof filename !== "string" || typeof contentType !== "string") {
    return Response.json({ error: "Invalid upload" }, { status: 400 });
  }
  // createDirectUpload allows whatever any attachment takes, which includes
  // large documents and recordings that only the server is meant to store.
  if (
    !IMAGE_CONTENT_TYPES.includes(contentType) ||
    byteSize > DIRECT_UPLOAD_MAX_BYTES
  ) {
    return Response.json(
      {
        error: `Uploads must be images of at most ${describeBytes(DIRECT_UPLOAD_MAX_BYTES)}`,
      },
      { status: 400 },
    );
  }
  const result = await createDirectUpload({
    filename,
    contentType,
    byteSize,
    createdById: viewer.id,
  });
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: 400 });
  }
  return Response.json(result);
}
