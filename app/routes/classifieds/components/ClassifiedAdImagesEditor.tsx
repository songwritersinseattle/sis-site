import { useRef, useState } from "react";
import { useFetcher } from "react-router";
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { move } from "@dnd-kit/helpers";
import {
  ATTACHMENT_DEFINITIONS,
  variantUrl,
  describeBytes,
} from "~/lib/attachments";
import { directUpload } from "@ballast-js/attachments/client";
import {
  imageAccept,
  prepareImageUpload,
} from "@ballast-js/attachments/client/images";
import { Box } from "~/components/ui/Box";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";

type Photo = {
  id: number;
  url: string;
  variants?: Record<string, string>;
};

type FetcherData = { ok?: boolean; imageError?: string };

const PHOTOS = ATTACHMENT_DEFINITIONS.classified_ad.photos;

function PhotoTile({
  photo,
  index,
  total,
  onRemove,
}: {
  photo: Photo;
  index: number;
  total: number;
  onRemove: (photo: Photo) => void;
}) {
  const { ref, handleRef, isDragging } = useSortable({ id: photo.id, index });

  return (
    <li
      ref={ref}
      className={`w-36 space-y-1 ${isDragging ? "opacity-70" : ""}`}
    >
      <img
        src={variantUrl(photo, "thumb")}
        alt={`${index + 1} of ${total}`}
        className="h-36 w-36 object-cover border-2 border-black"
      />
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          ref={handleRef}
          aria-label={`Drag to reorder photo ${index + 1}`}
          className="cursor-grab touch-none px-1 text-gray-500 hover:text-black"
        >
          <span aria-hidden="true">⠿</span>
        </button>
        <button
          type="button"
          className="underline text-gray-600 hover:text-black"
          onClick={() => onRemove(photo)}
        >
          Remove
        </button>
      </div>
    </li>
  );
}

/**
 * An ad's photos on its edit page: upload, drag to reorder, remove. The
 * browser uploads straight to storage (directUpload) and then asks the server
 * to attach the upload to the ad; the server checks the file again, so the
 * checks here only save a round trip.
 */
export function ClassifiedAdImagesEditor({ images }: { images: Photo[] }) {
  const addFetcher = useFetcher<FetcherData>();
  const removeFetcher = useFetcher<FetcherData>();
  const reorderFetcher = useFetcher<FetcherData>();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Photo | null>(null);

  // Show the dropped order straight away: while the save is in flight, follow
  // the ids being submitted. If it fails the loader's order shows again.
  const submittedIds = reorderFetcher.formData?.getAll("id").map(Number);
  const photos = submittedIds
    ? submittedIds.flatMap((id) => images.find((p) => p.id === id) ?? [])
    : images;
  const busy =
    uploading || addFetcher.state !== "idle" || removeFetcher.state !== "idle";
  const serverError =
    addFetcher.data?.imageError ??
    reorderFetcher.data?.imageError ??
    removeFetcher.data?.imageError ??
    null;
  const full = photos.length >= PHOTOS.max;

  function saveOrder(orderedIds: number[]) {
    const formData = new FormData();
    formData.set("_action", "reorderImages");
    for (const id of orderedIds) formData.append("id", String(id));
    reorderFetcher.submit(formData, { method: "post" });
  }

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadError(null);

    setUploading(true);
    try {
      const upload = await prepareImageUpload(file, PHOTOS, "Photos");
      const blobId = await directUpload(upload);
      addFetcher.submit(
        { _action: "addImage", blobId: String(blobId) },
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
    <Box>
      <div className="space-y-3">
        <h2 className="font-serif text-xl font-bold">Photos</h2>
        <p className="text-sm text-gray-600">
          Up to {PHOTOS.max} photos, {describeBytes(PHOTOS.maxBytes)} each. The
          first is the one shown in the listing; drag to reorder.
        </p>

        {photos.length > 0 && (
          <DragDropProvider
            onDragEnd={(event) => {
              if (event.canceled) return;
              const ids = photos.map((p) => p.id);
              const reordered = move(ids, event);
              if (reordered.some((id, i) => id !== ids[i]))
                saveOrder(reordered);
            }}
          >
            <ul className="flex flex-wrap gap-4 list-none p-0">
              {photos.map((photo, index) => (
                <PhotoTile
                  key={photo.id}
                  photo={photo}
                  index={index}
                  total={photos.length}
                  onRemove={setRemoving}
                />
              ))}
            </ul>
          </DragDropProvider>
        )}

        {full ? (
          <p className="text-sm text-gray-600">
            This ad has the most photos it can. Remove one to add another.
          </p>
        ) : (
          <div>
            <input
              ref={inputRef}
              type="file"
              accept={imageAccept(PHOTOS.contentTypes)}
              onChange={handleFile}
              disabled={busy}
              aria-label="Add a photo"
              className="text-sm"
            />
            {busy && <p className="text-sm text-gray-500 mt-1">Uploading…</p>}
          </div>
        )}

        {(uploadError ?? serverError) && (
          <p role="alert" className="text-sm text-red-600">
            {uploadError ?? serverError}
          </p>
        )}

        <ConfirmDialog
          open={removing !== null}
          onOpenChange={(open) => !open && setRemoving(null)}
          title="Remove this photo?"
          description="The photo is deleted from the ad."
          confirmLabel="Remove"
          destructive
          onConfirm={async () => {
            await removeFetcher.submit(
              { _action: "removeImage", imageId: String(removing!.id) },
              { method: "post" },
            );
          }}
        />
      </div>
    </Box>
  );
}
