import { announceEventJob } from "~/jobs/announceEvent";

/**
 * Kicks off the fan-out that determines the current newEvent-opted-in
 * membership and emails each of them — deliberately not done inline in the
 * admin action that calls this, so a host/admin clicking "Announce this
 * event" gets a fast response instead of the request thread waiting on a
 * possibly-large member select + a batch of notification jobs (#66).
 */
export async function enqueueEventAnnouncement(eventId: number): Promise<void> {
  await announceEventJob.perform({ eventId });
}
