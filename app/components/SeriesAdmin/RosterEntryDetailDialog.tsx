import { Dialog } from "radix-ui";
import { Cross1Icon } from "@radix-ui/react-icons";
import { DialogField } from "~/components/SeriesAdmin/DialogField";
import { Modal } from "~/components/ui/Modal";
import { TextAnchor } from "~/components/ui/TextAnchor";
import {
  paymentStatusLabel,
  type RosterEntryDisplay,
} from "~/lib/events/display";

export function RosterEntryDetailDialog({
  entry,
  onOpenChange,
}: {
  entry: RosterEntryDisplay | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Modal
      open={entry !== null}
      onOpenChange={(open) => !open && onOpenChange(false)}
      className="w-full max-w-lg max-h-[85vh] overflow-y-auto"
    >
      {entry && (
        <>
          <Dialog.Close
            aria-label="Close"
            className="absolute top-4 right-4 hover:cursor-pointer"
          >
            <Cross1Icon className="w-5 h-5" />
          </Dialog.Close>
          <Dialog.Title className="font-serif text-xl font-bold">
            {entry.name}
          </Dialog.Title>
          <Dialog.Description className="text-sm text-gray-500 mb-4">
            {entry.tierName ?? "Attendee"}
          </Dialog.Description>
          <dl className="space-y-3 text-sm">
            <DialogField label="Email" value={entry.email} />
            {entry.url && (
              <DialogField
                label="URL"
                value={
                  <TextAnchor
                    href={entry.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {entry.url}
                  </TextAnchor>
                }
              />
            )}
            {entry.answers.map((answer) => (
              <DialogField
                key={answer.slug}
                label={answer.label}
                value={answer.value ?? "—"}
              />
            ))}
            <DialogField label="Notes" value={entry.notes ?? "—"} />
            <DialogField
              label="Payment"
              value={paymentStatusLabel(entry.paymentStatus)}
            />
          </dl>
        </>
      )}
    </Modal>
  );
}
