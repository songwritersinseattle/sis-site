import {
  singleImageAction,
  type SingleImageActionResult,
} from "~/lib/singleImageAction.server";
import { attachBlob, purgeAttachments } from "~/lib/attachments.server";

/**
 * The profile photo's actions (see ProfilePhotoEditor), shared by every page
 * that shows it. Returns null if `actionType` isn't one of them, so the
 * route's own switch can carry on. `userId` is whose photo it is, `actorId`
 * who's changing it (an admin, on someone else's profile).
 */
export function profilePhotoAction(
  actionType: string,
  formData: FormData,
  userId: string,
  actorId: string = userId,
): Promise<SingleImageActionResult | null> {
  return singleImageAction(actionType, formData, {
    setAction: "setPhoto",
    removeAction: "removePhoto",
    set: (blobId) =>
      attachBlob({
        recordType: "user",
        recordId: userId,
        name: "photo",
        blobId,
        actorId,
      }),
    remove: () => purgeAttachments("user", userId, undefined, "photo"),
  });
}
