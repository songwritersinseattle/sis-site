import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { useState } from "react";
import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";

type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  destructive = false,
  onConfirm,
}: ConfirmDialogProps) {
  const [confirming, setConfirming] = useState(false);

  async function handleConfirm() {
    setConfirming(true);
    try {
      await onConfirm();
    } finally {
      setConfirming(false);
      onOpenChange(false);
    }
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} className="w-full max-w-md">
      <Dialog.Title className="font-serif text-xl font-bold mb-2">
        {title}
      </Dialog.Title>
      <Dialog.Description className="text-gray-600 mb-6">
        {description}
      </Dialog.Description>
      <div className="flex justify-end gap-3">
        <Dialog.Close asChild>
          <button className="px-6 py-2 rounded-full border-2 border-black hover:bg-gray-100">
            Cancel
          </button>
        </Dialog.Close>
        <Button
          type="button"
          className={destructive ? "bg-red-600 hover:bg-red-800" : undefined}
          disabled={confirming}
          onClick={handleConfirm}
        >
          {confirming ? "…" : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
