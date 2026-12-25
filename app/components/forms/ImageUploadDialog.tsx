import { directUpload } from "@ballast-js/attachments/client";
import {
  imageAccept,
  prepareImageUpload,
} from "@ballast-js/attachments/client/images";
import { Dialog } from "radix-ui";
import { useId, useState } from "react";
import { TextInput } from "~/components/forms/Forms";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { ATTACHMENT_DEFINITIONS } from "~/lib/attachments";

const IMAGES = ATTACHMENT_DEFINITIONS.cms_library.images;

export type UploadedImage = { url: string; alt: string };

/** Uploads a file into the CMS image library and returns its URL. */
async function uploadContentImage(file: File): Promise<string> {
  const upload = await prepareImageUpload(file, IMAGES, "Images");
  const blobId = await directUpload(upload);
  const response = await fetch("/api/content-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ blobId }),
  });
  const result = (await response.json().catch(() => null)) as {
    url?: string;
    error?: string;
  } | null;
  if (!response.ok || !result?.url) {
    throw new Error(result?.error ?? "Upload failed");
  }
  return result.url;
}

export function ImageUploadDialog({
  open,
  onOpenChange,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded: (image: UploadedImage) => void;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} className="w-full max-w-md">
      <Dialog.Title className="font-serif text-xl font-bold mb-4">
        Insert image
      </Dialog.Title>
      <ImageUploadForm onOpenChange={onOpenChange} onUploaded={onUploaded} />
    </Modal>
  );
}

// Radix unmounts the dialog content when it closes, so this starts empty each
// time the dialog opens.
function ImageUploadForm({
  onOpenChange,
  onUploaded,
}: {
  onOpenChange: (open: boolean) => void;
  onUploaded: (image: UploadedImage) => void;
}) {
  const fileId = useId();
  const altId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function insert() {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const url = await uploadContentImage(file);
      onUploaded({ url, alt: alt.trim() });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      setUploading(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // The dialog is portalled out of the page form in the DOM, but React
        // events still bubble to it, which would save the page.
        e.stopPropagation();
        void insert();
      }}
    >
      <label className="block font-bold mb-1" htmlFor={fileId}>
        Image file
      </label>
      <input
        id={fileId}
        type="file"
        accept={imageAccept(IMAGES.contentTypes)}
        disabled={uploading}
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        className="text-sm mb-4"
      />
      <label className="block font-bold mb-1" htmlFor={altId}>
        Description (alt text)
      </label>
      <TextInput
        id={altId}
        value={alt}
        onChange={(e) => setAlt(e.target.value)}
        className="mb-4"
      />
      {error && (
        <p role="alert" className="text-sm text-red-600 mb-4">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3">
        <Dialog.Close asChild>
          <button
            type="button"
            className="px-6 py-2 rounded-full border-2 border-black hover:bg-gray-100"
          >
            Cancel
          </button>
        </Dialog.Close>
        <Button type="submit" disabled={!file || uploading}>
          {uploading ? "Uploading…" : "Insert"}
        </Button>
      </div>
    </form>
  );
}
