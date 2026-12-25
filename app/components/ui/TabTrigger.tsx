import { Tabs } from "radix-ui";
import type { ComponentProps } from "react";

/**
 * Radix `Tabs.Trigger` with the app's standard tab styling — otherwise
 * copy-pasted at every tab-bar call site (`RequestsTable`,
 * `UpcomingEventsSection`).
 */
export function TabTrigger(props: ComponentProps<typeof Tabs.Trigger>) {
  return (
    <Tabs.Trigger
      {...props}
      className="px-4 py-2 text-sm font-medium text-gray-600 cursor-pointer data-[state=active]:bg-black data-[state=active]:text-white hover:text-black"
    />
  );
}
