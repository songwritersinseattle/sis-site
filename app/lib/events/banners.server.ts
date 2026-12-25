import { db } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import { getAttachmentUrls } from "~/lib/attachments.server";

/**
 * Banner images live only in attachments (`event.banner` and
 * `event_series.banner`), not on the event and series rows, so anything that
 * shows one loads it here, for the whole list at once: a fixed handful of
 * queries (the files and their variants, for events and for series) however
 * many events there are.
 */

/**
 * The size to show a banner at: a variant (see ATTACHMENT_DEFINITIONS).
 * `email` is a JPEG, for mail clients that can't show WebP or AVIF;
 * `original` is the file as uploaded. A variant that hasn't been generated yet
 * shows the original.
 */
export type BannerSize = "card" | "large" | "email" | "original";

const variantName = (size: BannerSize) =>
  size === "original" ? undefined : size;

/**
 * The banner each event shows: its own if it has one, else its series'.
 * Keys are event ids; an event with neither has no entry.
 */
export async function getBannerUrls(
  eventRows: { id: number; seriesId: number | null }[],
  size: BannerSize,
  dbOrTx: ReadDb = db,
): Promise<Map<number, string>> {
  const seriesIds = [
    ...new Set(eventRows.flatMap((e) => (e.seriesId ? [e.seriesId] : []))),
  ];
  const [own, inherited] = await Promise.all([
    getAttachmentUrls(
      "event",
      eventRows.map((e) => e.id),
      "banner",
      dbOrTx,
      variantName(size),
    ),
    getAttachmentUrls(
      "event_series",
      seriesIds,
      "banner",
      dbOrTx,
      variantName(size),
    ),
  ]);

  const banners = new Map<number, string>();
  for (const { id, seriesId } of eventRows) {
    const url =
      own.get(String(id)) ??
      (seriesId ? inherited.get(String(seriesId)) : undefined);
    if (url) banners.set(id, url);
  }
  return banners;
}

/** The banner of each series, by series id. */
export async function getSeriesBannerUrls(
  seriesIds: number[],
  size: BannerSize,
  dbOrTx: ReadDb = db,
): Promise<Map<number, string>> {
  const urls = await getAttachmentUrls(
    "event_series",
    seriesIds,
    "banner",
    dbOrTx,
    variantName(size),
  );
  return new Map([...urls].map(([id, url]) => [Number(id), url]));
}
