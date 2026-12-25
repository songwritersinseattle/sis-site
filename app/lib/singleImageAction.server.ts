export type SingleImageActionResult = { imageError?: string; ok?: true };

/**
 * The actions behind SingleImageEditor, shared by every page that has one: a
 * route passes how to set (attachBlob) and remove (purgeAttachments) its
 * image and calls this first. Returns
 * null if `actionType` isn't one of the two, so the route's own switch can
 * carry on.
 */
export async function singleImageAction(
  actionType: string,
  formData: FormData,
  {
    setAction,
    removeAction,
    set,
    remove,
  }: {
    setAction: string;
    removeAction: string;
    set: (
      blobId: number,
    ) => Promise<{ attachment: unknown } | { error: string }>;
    remove: () => Promise<void>;
  },
): Promise<SingleImageActionResult | null> {
  if (actionType === setAction) {
    const raw = formData.get("blobId");
    const blobId = typeof raw === "string" && raw ? Number(raw) : NaN;
    if (!Number.isInteger(blobId)) return { imageError: "Pick an image" };
    const result = await set(blobId);
    return "error" in result ? { imageError: result.error } : { ok: true };
  }
  if (actionType === removeAction) {
    await remove();
    return { ok: true };
  }
  return null;
}
