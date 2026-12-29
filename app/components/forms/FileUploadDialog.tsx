import { directUpload } from "@ballast-js/attachments/client";
import { Dialog } from "radix-ui";
import { useId, useState } from "react";
import { TextInput } from "~/components/forms/Forms";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import {
  ATTACHMENT_DEFINITIONS,
  CMS_FILE_LIBRARY,
  describeBytes,
} from "~/lib/attachments";

const { maxBytes } = ATTACHMENT_DEFINITIONS.cms_library[CMS_FILE_LIBRARY.name];

/** `text` is empty if none was typed, so that selected text can be linked instead. */
export type UploadedFile = { url: string; text: string; filename: string };

/** Uploads a file into the CMS file library and returns its URL. */
async function uploadContentFile(file: File): Promise<string> {
  if (file.size > maxBytes) {
    throw new Error(`Files can be at most ${describeBytes(maxBytes)}`);
  }
  const blobId = await directUpload(file, { endpoint: "/api/content-files" });
  const response = await fetch("/api/content-files", {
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

export function FileUploadDialog({
  open,
  onOpenChange,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded: (file: UploadedFile) => void;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} className="w-full max-w-md">
      <Dialog.Title className="font-serif text-xl font-bold mb-4">
        Insert file link
      </Dialog.Title>
      <FileUploadForm onOpenChange={onOpenChange} onUploaded={onUploaded} />
    </Modal>
  );
}

// Radix unmounts the dialog content when it closes, so this starts empty each
// time the dialog opens.
function FileUploadForm({
  onOpenChange,
  onUploaded,
}: {
  onOpenChange: (open: boolean) => void;
  onUploaded: (file: UploadedFile) => void;
}) {
  const fileId = useId();
  const textId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function insert() {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const url = await uploadContentFile(file);
      onUploaded({ url, text: text.trim(), filename: file.name });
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
        File
      </label>
      <input
        id={fileId}
        type="file"
        disabled={uploading}
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        className="text-sm mb-4"
      />
      <label className="block font-bold mb-1" htmlFor={textId}>
        Link text (optional)
      </label>
      <TextInput
        id={textId}
        value={text}
        onChange={(e) => setText(e.target.value)}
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
