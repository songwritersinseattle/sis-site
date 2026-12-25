import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import { type ClassifiedStatus } from "~/lib/db/schema";
import { purgeAttachments } from "~/lib/attachments.server";
import {
  getClassifiedAdPhotos,
  type ClassifiedAdPhoto,
} from "~/lib/classifieds.server";
import { getUnresolvedReports, resolveReports } from "~/lib/reports.server";
import {
  deleteAd,
  listAdsForModeration,
} from "~/lib/repositories/classifiedAds.server";

export type ReportedClassifiedAd = {
  adId: number;
  title: string;
  description: string;
  status: ClassifiedStatus;
  categoryName: string;
  createdAt: Date;
  images: ClassifiedAdPhoto[];
  poster: {
    userId: string;
    name: string;
    email: string;
    banned: boolean;
    postingSuspended: boolean;
  };
  reportCount: number;
  reasons: string[];
  reporterNames: string[];
};

/**
 * The admin moderation queue for classified ads (#208): every ad with at
 * least one unresolved report, oldest report first, with its poster's
 * moderation state alongside so an admin can act on the poster from the
 * same row.
 */
export async function getReportedClassifiedAds(
  dbOrTx: ReadDb = db,
): Promise<ReportedClassifiedAd[]> {
  const groups = await getUnresolvedReports("classified_ad", dbOrTx);
  if (groups.length === 0) return [];

  const adIds = groups.flatMap(({ target }) =>
    target.kind === "classified_ad" ? [target.adId] : [],
  );
  const rows = await listAdsForModeration(dbOrTx, adIds);
  const byId = new Map(rows.map((row) => [row.adId, row]));
  const imagesByAd = await getClassifiedAdPhotos(adIds, dbOrTx);

  return groups.flatMap((group) => {
    if (group.target.kind !== "classified_ad") return [];
    const row = byId.get(group.target.adId);
    // The ad was deleted after it was reported; its reports cascade away
    // with it, so this only covers a race with the query above.
    if (!row) return [];
    return [
      {
        adId: row.adId,
        title: row.title,
        description: row.description,
        status: row.status,
        categoryName: row.categoryName,
        createdAt: row.createdAt,
        images: imagesByAd.get(row.adId) ?? [],
        poster: {
          userId: row.posterId,
          name: row.posterName,
          email: row.posterEmail,
          banned: row.posterBanned ?? false,
          postingSuspended: row.postingRestrictionId !== null,
        },
        reportCount: group.reportCount,
        reasons: group.reasons,
        reporterNames: group.reporterNames,
      },
    ];
  });
}

/** Marks an ad's reports handled without changing the ad. */
export async function dismissClassifiedAdReports(
  adId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await resolveReports({ kind: "classified_ad", adId }, dbOrTx);
}

/**
 * Removes an ad for good, and its photos' stored files. Its reports go with
 * it (they cascade), which is what takes it out of the queue; a conversation
 * about it is kept, just no longer linked to it.
 */
export async function deleteClassifiedAd(
  adId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await deleteAd(dbOrTx, adId);
  // Attachments have no foreign key to their record, so they don't cascade.
  await purgeAttachments("classified_ad", adId, dbOrTx);
}
