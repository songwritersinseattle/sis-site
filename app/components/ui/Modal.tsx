import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import clsx from "clsx";

/**
 * The overlay + centered-content shell every Radix dialog in this codebase
 * hand-rolled separately (ConfirmDialog, RsvpButton's edit/cancel dialog,
 * ApplicationDetailDialog, RosterEntryDetailDialog, MarkdownEditorField's
 * insert-link dialog, events/detail.tsx's read-more dialog) — two of them
 * had already drifted from the rest by missing the z-40/z-50 that keeps a
 * dialog above other stacked content. `className` carries only what
 * actually varies between them: sizing (max-w-*), and whether the content
 * scrolls (max-h-*, overflow-y-auto).
 */
export function Modal({
  open,
  onOpenChange,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/50 z-40" />
        <Dialog.Content
          className={clsx(
            "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white border-2 border-black p-6 shadow-lg z-50",
            className,
          )}
        >
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
