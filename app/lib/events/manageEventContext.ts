import { createContext } from "react-router";
import type { loadEvent } from "./loadEvent.server";

type LoadedEvent = NonNullable<Awaited<ReturnType<typeof loadEvent>>>;

export type ManageEventContextValue = LoadedEvent & {
  /**
   * Managing who else can review or manage this event is a bigger
   * escalation surface than the rest of these pages, so it stays
   * admin-only even though a plain host can reach everything else here
   * (#183, #269).
   */
  canManageGrants: boolean;
};

/**
 * Set once by manage-layout.tsx's middleware (auth + manage-event ability check,
 * loadEvent) and read by every /events/:eventId/manage/* tab's own
 * loader/action — so the check and the query happen exactly once per
 * request no matter how many tabs' loaders/actions run against it.
 */
export const manageEventContext = createContext<ManageEventContextValue | null>(
  null,
);
