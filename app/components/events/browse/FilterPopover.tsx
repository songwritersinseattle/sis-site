import { Popover } from "radix-ui";
import type { ReactNode } from "react";
import { FunnelIcon } from "~/components/icons/FunnelIcon";
import { Button } from "~/components/ui/Button";

/**
 * The filters on a narrow screen: a "Filter" button with the dropdowns in a
 * popover. The button counts the filters in effect, since they're out of
 * sight.
 */
export function FilterPopover({
  activeCount,
  children,
}: {
  activeCount: number;
  children: ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="inline-flex items-center gap-2"
        >
          <FunnelIcon />
          {activeCount > 0 ? `Filter (${activeCount})` : "Filter"}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label="Filters"
          className="z-50 flex max-w-[calc(100vw-1rem)] flex-col items-start gap-3 rounded-lg border-2 border-black bg-white p-4 shadow-lg"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
