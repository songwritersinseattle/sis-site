import type { AppAbility } from "~/lib/abilities";
import { variantUrl } from "~/lib/attachments";
import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { db, type DbOrTx } from "~/lib/db";
import { getAttachments, type Attachment } from "~/lib/attachments.server";
import type { ReadDb } from "~/lib/db-context";
import {
  classifiedAdExpiresAt,
  classifiedAdReminderCutoff,
  classifiedAdRenewalCutoff,
  type ClassifiedStatus,
} from "~/lib/db/schema";
import {
  countCategoriesWithId,
  listCategoriesWithOpenAdCounts,
  listCategoryOptions,
} from "~/lib/repositories/classifiedCategories.server";
import {
  countOpenAds,
  expireOpenAds,
  findAdById,
  findAdForView,
  insertAd,
  listOpenAds,
  listOpenAdsExpiringBetween,
  reopenRenewableAd,
  updateAd,
  updateAdInStatus,
} from "~/lib/repositories/classifiedAds.server";

/** One of an ad's photos, as the pages show it. */
export type ClassifiedAdPhoto = Pick<Attachment, "id" | "url" | "variants">;

/** Each of these ads' photos, in display order. Ads without any have no entry. */
export async function getClassifiedAdPhotos(
  adIds: number[],
  dbOrTx: ReadDb = db,
): Promise<Map<number, ClassifiedAdPhoto[]>> {
  const byAd = await getAttachments("classified_ad", adIds, "photos", dbOrTx);
  return new Map(
    [...byAd].map(([adId, photos]) => [
      Number(adId),
      photos.map(({ id, url, variants }) => ({ id, url, variants })),
    ]),
  );
}

export type ClassifiedAdValues = {
  title: string;
  description: string;
  categoryId: number;
};

/** Categories in display order, for the post/edit form's picker. */
export async function listClassifiedCategoryOptions(dbOrTx: ReadDb) {
  return listCategoryOptions(dbOrTx);
}

/**
 * Categories in display order with how many *open* ads each has, for the
 * browse page's filter. (The admin list counts ads in every status instead.)
 */
export async function listClassifiedCategoriesWithOpenAdCounts(dbOrTx: ReadDb) {
  return listCategoriesWithOpenAdCounts(dbOrTx);
}

export const CLASSIFIEDS_PER_PAGE = 20;

/**
 * One page of open ads, newest first, optionally narrowed to a category.
 * `page` is clamped into range, so a stale `?page=` past the end shows the
 * last page rather than an empty one.
 */
export async function listOpenClassifiedAds(
  dbOrTx: ReadDb,
  { categoryId, page }: { categoryId: number | null; page: number },
) {
  const total = await countOpenAds(dbOrTx, categoryId);
  const totalPages = Math.max(1, Math.ceil(total / CLASSIFIEDS_PER_PAGE));
  const currentPage = Math.min(Math.max(1, page), totalPages);

  const ads = await listOpenAds(dbOrTx, categoryId, {
    limit: CLASSIFIEDS_PER_PAGE,
    offset: (currentPage - 1) * CLASSIFIEDS_PER_PAGE,
  });

  const [images, posterPhotos] = await Promise.all([
    getClassifiedAdPhotos(
      ads.map((ad) => ad.id),
      dbOrTx,
    ),
    getUserPhotoUrls(
      ads.map((ad) => ad.posterId),
      dbOrTx,
    ),
  ]);
  return {
    ads: ads.map((ad) => ({
      ...ad,
      posterImage: posterPhotos.get(ad.posterId) ?? null,
      thumbnailUrl: images.get(ad.id)?.[0]
        ? variantUrl(images.get(ad.id)![0], "thumb")
        : null,
    })),
    total,
    currentPage,
    totalPages,
  };
}

/**
 * One ad with its category and poster, in any status (fulfilled and expired
 * ads stay viewable by direct link, they're just hidden from the listing).
 * Null if there's no such ad.
 */
export async function getClassifiedAdForViewing(adId: number, dbOrTx: ReadDb) {
  const ad = await findAdForView(dbOrTx, adId);
  if (!ad) return null;
  const posterPhotos = await getUserPhotoUrls([ad.posterId], dbOrTx);
  return { ...ad, posterImage: posterPhotos.get(ad.posterId) ?? null };
}

/**
 * The ad a member is responding to (#205), if they can: it must exist, still
 * be open (there's nothing to respond to on a fulfilled or expired one), and
 * not be their own. `rawAdId` is the unvalidated `?ad=` param.
 */
export async function getRespondableClassifiedAd(
  rawAdId: string | null,
  viewerId: string,
  dbOrTx: ReadDb,
) {
  const adId = Number(rawAdId);
  if (rawAdId === null || !Number.isInteger(adId)) return null;
  const ad = await getClassifiedAdForViewing(adId, dbOrTx);
  if (!ad || ad.status !== "open" || ad.posterId === viewerId) return null;
  return ad;
}

export async function classifiedCategoryExists(
  categoryId: number,
  dbOrTx: ReadDb = db,
): Promise<boolean> {
  return (await countCategoriesWithId(dbOrTx, categoryId)) > 0;
}

export async function createClassifiedAd(
  posterId: string,
  values: ClassifiedAdValues,
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  const ad = await insertAd(dbOrTx, { ...values, posterId });
  return ad;
}

async function getClassifiedAdById(adId: number, dbOrTx: ReadDb) {
  return (await findAdById(dbOrTx, adId)) ?? null;
}

/**
 * An ad, only if `ability` may edit it (its poster, or an admin, #208) —
 * callers get null for both a missing ad and one they may not touch, so an
 * ad's existence isn't revealed to other users through the edit routes.
 */
export async function getClassifiedAdForEditing(
  adId: number,
  ability: AppAbility,
  dbOrTx: ReadDb = db,
) {
  const ad = await getClassifiedAdById(adId, dbOrTx);
  return ad && ability.canOne("update", "ClassifiedAd", ad) ? ad : null;
}

/**
 * Edits an ad's content: the poster's own, or anyone's for an admin (#208).
 * Returns false if there's no such ad or `ability` may not edit it.
 */
export async function updateClassifiedAd(
  adId: number,
  ability: AppAbility,
  values: ClassifiedAdValues,
  dbOrTx: DbOrTx = db,
): Promise<boolean> {
  if (!(await getClassifiedAdForEditing(adId, ability, dbOrTx))) return false;
  const updated = await updateAd(dbOrTx, adId, values);
  return updated.length > 0;
}

/** The ad, only if `ability` may manage it — its poster, not an admin. */
async function getClassifiedAdForManaging(
  adId: number,
  ability: AppAbility,
  dbOrTx: ReadDb,
) {
  const ad = await getClassifiedAdById(adId, dbOrTx);
  return ad && ability.canOne("manage", "ClassifiedAd", ad) ? ad : null;
}

/**
 * Marks the poster's own ad fulfilled, or reopens a fulfilled one. An
 * expired ad can't be switched this way (use renewClassifiedAd), nor can
 * anyone else's, an admin's included. Reopening starts a fresh term, since the old one may have
 * run out while the ad was fulfilled. Returns whether a row changed.
 */
export async function setClassifiedAdFulfilled(
  adId: number,
  ability: AppAbility,
  fulfilled: boolean,
  dbOrTx: DbOrTx = db,
): Promise<boolean> {
  if (!(await getClassifiedAdForManaging(adId, ability, dbOrTx))) return false;
  const from: ClassifiedStatus = fulfilled ? "open" : "fulfilled";
  const to: ClassifiedStatus = fulfilled ? "fulfilled" : "open";
  const updated = await updateAdInStatus(
    dbOrTx,
    adId,
    from,
    fulfilled
      ? { status: to }
      : { status: to, expiresAt: classifiedAdExpiresAt() },
  );
  return updated.length > 0;
}

/**
 * Gives the poster's own ad a fresh term from `now`, reopening it if it had
 * expired. An expired ad can always be renewed; an open one only within the
 * renewal window before its expiry (see classifiedAdRenewalCutoff). A
 * fulfilled one is reopened with setClassifiedAdFulfilled instead, and
 * nobody else's can be touched. Returns whether a row changed.
 */
export async function renewClassifiedAd(
  adId: number,
  ability: AppAbility,
  now: Date = new Date(),
  dbOrTx: DbOrTx = db,
): Promise<boolean> {
  if (!(await getClassifiedAdForManaging(adId, ability, dbOrTx))) return false;
  const renewed = await reopenRenewableAd(
    dbOrTx,
    adId,
    classifiedAdRenewalCutoff(now),
    classifiedAdExpiresAt(now),
  );
  return renewed.length > 0;
}

/**
 * The open ads that are within the reminder window of expiring (#490), with
 * what the reminder sweep needs to claim each one's reminder for this term
 * (see classifiedAdReminderKey). Doesn't say whether it was already sent:
 * that's what the claim is for.
 */
export async function findClassifiedAdsDueForReminder(
  now: Date = new Date(),
  dbOrTx: DbOrTx = db,
): Promise<{ id: number; expiresAt: Date }[]> {
  return listOpenAdsExpiringBetween(
    dbOrTx,
    now,
    classifiedAdReminderCutoff(now),
  );
}

/**
 * The sweep claim for an ad's expiry reminder this term. The expiry is in it,
 * so renewing or reopening the ad, which gives it a new expiry, starts a new
 * term with its own reminder. (Migration 0026 writes keys in this format for
 * reminders already sent.)
 */
export function classifiedAdReminderKey(ad: {
  id: number;
  expiresAt: Date;
}): string {
  return `classified-ad-reminder:${ad.id}:${ad.expiresAt.getTime()}`;
}

/**
 * Marks every open ad past its `expiresAt` as expired; run on a schedule
 * (app/handlers/expire-classified-ads.ts). Only open ads are touched, so a
 * fulfilled ad stays fulfilled. Returns how many it expired.
 */
export async function expireClassifiedAds(
  now: Date = new Date(),
  dbOrTx: DbOrTx = db,
): Promise<number> {
  const expired = await expireOpenAds(dbOrTx, now);
  return expired.length;
}
