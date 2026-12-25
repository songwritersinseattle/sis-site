import { useId, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { directUpload } from "@ballast-js/attachments/client";
import {
  imageAccept,
  prepareImageUpload,
} from "@ballast-js/attachments/client/images";

type ImageDefinition = {
  contentTypes: readonly string[];
  maxBytes: number;
};

/**
 * A single image (a profile photo, a banner): upload or remove it right away,
 * not as a field of the form around it. The browser uploads straight to
 * storage (directUpload) and then posts `setAction` with the blob id to the
 * page's action (see singleImageAction); the server checks the file again, so
 * the checks here only save a round trip. `inheritedImage` is what shows
 * when there's no image of its own, as a default the upload would override.
 */
export function SingleImageEditor({
  label,
  image,
  inheritedImage = null,
  definition,
  setAction,
  removeAction,
}: {
  label: string;
  image: string | null;
  inheritedImage?: string | null;
  definition: ImageDefinition;
  setAction: string;
  removeAction: string;
}) {
  const inputId = useId();
  const fetcher = useFetcher<{ imageError?: string }>();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const busy = uploading || fetcher.state !== "idle";
  const error = uploadError ?? fetcher.data?.imageError ?? null;

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadError(null);

    setUploading(true);
    try {
      const upload = await prepareImageUpload(file, definition, "Images");
      const blobId = await directUpload(upload);
      fetcher.submit(
        { _action: setAction, blobId: String(blobId) },
        { method: "post" },
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className="mb-4">
      <label className="block font-bold mb-1" htmlFor={inputId}>
        {label}
      </label>

      {image ? (
        <div className="mb-2 flex items-start gap-3">
          <img
            src={image}
            alt=""
            className="w-32 h-32 object-cover border-2 border-black"
          />
          <button
            type="button"
            className="text-sm underline text-gray-600 hover:text-black"
            disabled={busy}
            onClick={() =>
              fetcher.submit({ _action: removeAction }, { method: "post" })
            }
          >
            Remove
          </button>
        </div>
      ) : (
        inheritedImage && (
          <div className="mb-2 flex items-start gap-3">
            <img
              src={inheritedImage}
              alt=""
              className="w-32 h-32 object-cover border-2 border-black opacity-70"
            />
            <p className="text-sm text-gray-600">
              Inherited from the series. Upload an image to use a different one
              for this event.
            </p>
          </div>
        )
      )}

      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={imageAccept(definition.contentTypes)}
        onChange={handleFile}
        disabled={busy}
        className="text-sm"
      />

      {busy && <p className="text-sm text-gray-500 mt-1">Saving…</p>}
      {error && (
        <p role="alert" className="text-sm text-red-600 mt-1">
          {error}
        </p>
      )}
    </div>
  );
}
