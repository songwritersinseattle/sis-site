import type { ListmonkSyncMessage } from "~/lib/listmonkSync";
import { defineJob, type JobContext } from "./defineJob";

type ListmonkConfig = NonNullable<JobContext["listmonk"]>;

type ListmonkSubscribersQueryResponse = {
  data: { results: { id: number }[] };
};

function authHeader(config: ListmonkConfig): string {
  const token = Buffer.from(`${config.apiUser}:${config.apiKey}`).toString(
    "base64",
  );
  return `Basic ${token}`;
}

async function listmonkFetch(
  config: ListmonkConfig,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const response = await fetch(new URL(path, config.url), {
    ...init,
    headers: {
      ...init?.headers,
      Authorization: authHeader(config),
      "Content-Type": "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(
      `Listmonk API request to ${path} failed: ${response.status} ${await response.text()}`,
    );
  }
  return response;
}

async function findSubscriberIdByEmail(
  config: ListmonkConfig,
  email: string,
): Promise<number | undefined> {
  const escapedEmail = email.replace(/'/g, "''");
  const url = `/api/subscribers?query=${encodeURIComponent(
    `subscribers.email = '${escapedEmail}'`,
  )}`;
  const response = await listmonkFetch(config, url);
  const body = (await response.json()) as ListmonkSubscribersQueryResponse;
  return body.data.results[0]?.id;
}

/**
 * Upserts (or, for a member who never opted in, no-ops on) a member's
 * mailing-list subscription in Listmonk, so organizers can send occasional
 * manual mass-email campaigns from Listmonk's UI to whoever currently has
 * mailingListOptIn set (#59). Distinct from new-event announcements, which
 * this app emails directly rather than routing through Listmonk.
 *
 * Leaves confirmation status to Listmonk's own list configuration: for a
 * double opt-in list, subscribing here triggers Listmonk's confirmation
 * email, which is what a member checking the box expects to receive.
 *
 * Deliberately not run inline in the request path (see ~/lib/listmonk.server.ts's
 * enqueueListmonkSync): Listmonk's Postgres now lives on the shared RDS
 * instance and eagerly prepares ~100 SQL statements at boot (Listmonk's own
 * startup behavior, not something we control), measured at 25-42s on a cold
 * start.
 */
export const syncListmonkSubscriberJob = defineJob<ListmonkSyncMessage>({
  name: "syncListmonkSubscriber",
  async handler({ email, name, mailingListOptIn }, { listmonk }) {
    // enqueueListmonkSync only ever calls .perform() once all the
    // LISTMONK_* vars are confirmed set, so this is safe to assert here —
    // same reasoning the old standalone handler documented.
    const config = listmonk!;

    const existingId = await findSubscriberIdByEmail(config, email);
    if (existingId === undefined && !mailingListOptIn) return;

    const body = JSON.stringify({
      email,
      name,
      status: "enabled",
      lists: mailingListOptIn ? [Number(config.listId)] : [],
    });

    if (existingId === undefined) {
      await listmonkFetch(config, "/api/subscribers", {
        method: "POST",
        body,
      });
    } else {
      await listmonkFetch(config, `/api/subscribers/${existingId}`, {
        method: "PUT",
        body,
      });
    }
  },
});
