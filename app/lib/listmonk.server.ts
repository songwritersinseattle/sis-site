import { env } from "~/lib/env";
import type { ListmonkSyncMessage } from "~/lib/listmonkSync";
import { syncListmonkSubscriberJob } from "~/jobs/syncListmonkSubscriber";

function isConfigured(): boolean {
  return !!(
    env.LISTMONK_URL &&
    env.LISTMONK_API_USER &&
    env.LISTMONK_API_KEY &&
    env.LISTMONK_LIST_ID
  );
}

/**
 * Kicks off a member's mailing-list subscription sync (create/update/clear
 * in Listmonk, so organizers can send occasional manual mass-email
 * campaigns from Listmonk's UI to whoever currently has mailingListOptIn
 * set — #59).
 *
 * Deliberately not done inline: Listmonk's Postgres now lives on the shared
 * RDS instance and eagerly prepares ~100 SQL statements at boot (Listmonk's
 * own startup behavior, not something we control), which measured 25-42s on
 * a cold start — comfortably past this app's own Lambda timeout.
 *
 * No-ops entirely when Listmonk isn't configured (env vars are optional
 * until an API user + mailing list exist in its admin UI) — this is
 * Listmonk-specific config validation, separate from whichever job adapter
 * is selected.
 */
export async function enqueueListmonkSync(
  message: ListmonkSyncMessage,
): Promise<void> {
  if (!isConfigured()) return;

  await syncListmonkSubscriberJob.perform(message);
}
