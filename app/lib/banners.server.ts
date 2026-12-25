import { withPgAdvisoryLock } from "@ballast-js/database";
import { db, type DbOrTx } from "~/lib/db";
import type { ReadDb } from "~/lib/db-context";
import { banners, type BannerVariant } from "~/lib/db/schema";
import * as repo from "~/lib/repositories/banners.server";
import {
  countDismissalsOfBanner,
  findDismissal,
  insertDismissal,
} from "~/lib/repositories/bannerDismissals.server";

export type HomeBanner = {
  id: number;
  title: string | null;
  body: string;
  variant: BannerVariant;
  /**
   * Whether *this viewer* can dismiss it: the banner allows dismissal and
   * the viewer is logged in (a logged-out visitor has no account to
   * remember the dismissal on).
   */
  dismissible: boolean;
};

/**
 * The banners to show a viewer on the home page: active, inside the
 * optional [startsAt, endsAt) window, audience-matched (`everyone` banners
 * include logged-out visitors; `members` banners need a login), and not
 * dismissed by this user.
 */
export async function getActiveBannersForUser(
  dbOrTx: ReadDb,
  user: { id: string } | null,
  now: Date = new Date(),
): Promise<HomeBanner[]> {
  const rows = await repo.listLiveBannersForViewer(
    dbOrTx,
    user?.id ?? null,
    now,
  );

  return rows.map((banner) => ({
    id: banner.id,
    title: banner.title,
    body: banner.body,
    variant: banner.variant,
    dismissible: banner.dismissible && user !== null,
  }));
}

export class BannerNotDismissibleError extends Error {
  constructor(bannerId: number) {
    super(
      `Banner ${bannerId} does not exist, isn't showing right now, or cannot be dismissed`,
    );
    this.name = "BannerNotDismissibleError";
  }
}

export class BannerAlreadyDismissedError extends Error {
  constructor(bannerId: number) {
    super(`Banner ${bannerId} was already dismissed`);
    this.name = "BannerAlreadyDismissedError";
  }
}

/**
 * Records that a user dismissed a banner.
 *
 * Only a banner that is live right now (active, inside its window) and
 * dismissible can be dismissed: banner ids are sequential, so without that a
 * member could pre-dismiss drafts and future banners and never see them.
 * Throws BannerNotDismissibleError otherwise, and BannerAlreadyDismissedError
 * for a repeat (e.g. the same banner dismissed from two tabs) so the caller
 * can tell that expected case apart from a real failure. A truly concurrent
 * duplicate still hits the (bannerId, userId) primary key and throws, rather
 * than being silently ignored.
 */
export async function dismissBanner(
  userId: string,
  bannerId: number,
  dbOrTx: DbOrTx = db,
  now: Date = new Date(),
): Promise<void> {
  const banner = await repo.findLiveDismissibleBanner(dbOrTx, bannerId, now);
  if (!banner) {
    throw new BannerNotDismissibleError(bannerId);
  }

  const existing = await findDismissal(dbOrTx, bannerId, userId);
  if (existing) {
    throw new BannerAlreadyDismissedError(bannerId);
  }

  await insertDismissal(dbOrTx, { bannerId, userId });
}

export type BannerStatus = "active" | "scheduled" | "expired" | "inactive";

/**
 * Where a banner is in its lifecycle, for the admin list: `inactive` wins
 * over the schedule (an admin turned it off), then `scheduled` (not started
 * yet) and `expired` (past its end) are told apart from `active`.
 */
export function bannerStatus(
  banner: { active: boolean; startsAt: Date | null; endsAt: Date | null },
  now: Date = new Date(),
): BannerStatus {
  if (!banner.active) return "inactive";
  if (banner.startsAt && banner.startsAt > now) return "scheduled";
  if (banner.endsAt && banner.endsAt <= now) return "expired";
  return "active";
}

/** Every banner with how many members have dismissed it, for the admin list. */
export async function listBannersWithDismissalCounts(dbOrTx: ReadDb) {
  return repo.listBannersWithDismissalCounts(dbOrTx);
}

export type BannerValues = Omit<
  typeof banners.$inferInsert,
  "id" | "createdAt" | "updatedAt" | "sortOrder"
> & { sortOrder?: number | null };

/**
 * Creates a banner. Without an explicit `sortOrder` it goes after every
 * existing banner.
 */
export async function createBanner(
  values: BannerValues,
  dbOrTx: DbOrTx = db,
): Promise<{ id: number }> {
  return withPgAdvisoryLock(dbOrTx, "banners", async (tx) => {
    let sortOrder = values.sortOrder;
    if (sortOrder == null) {
      sortOrder = ((await repo.findMaxBannerSortOrder(tx)) ?? -1) + 1;
    }
    return repo.insertBanner(tx, { ...values, sortOrder });
  });
}

/**
 * `sortOrder` can be changed but never cleared: the column is NOT NULL, and
 * "blank means last" only makes sense when creating (see createBanner).
 */
export async function updateBanner(
  bannerId: number,
  values: Partial<Omit<BannerValues, "sortOrder">> & { sortOrder?: number },
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await repo.updateBanner(dbOrTx, bannerId, values);
}

/** Deleting a banner also deletes its dismissals (cascade). */
export async function deleteBanner(
  bannerId: number,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await repo.deleteBanner(dbOrTx, bannerId);
}

export async function countBannerDismissals(
  dbOrTx: ReadDb,
  bannerId: number,
): Promise<number> {
  return countDismissalsOfBanner(dbOrTx, bannerId);
}

export type BannerHistoryEntry = {
  id: number;
  title: string | null;
  body: string;
  variant: BannerVariant;
  /** When it went up: its start time, or when it was created if it has none. */
  postedAt: Date;
  /** When this member dismissed it, if they did. */
  dismissedAt: Date | null;
  /** Whether it is still on this member's home page right now. */
  showing: boolean;
};

/**
 * Every banner a logged-in member has been shown or could have been shown,
 * newest first, including ones they dismissed and ones that have since
 * expired — the member-facing "Announcements" history.
 *
 * A banner an admin turned off is left out, since it may be a draft nobody
 * ever saw — unless this member dismissed it. A dismissal proves they saw
 * it, so retiring a banner by deactivating it doesn't wipe it from their
 * history. (A retired banner they never dismissed does drop off: there's no
 * record of whether it was ever live for them.) Banners that haven't started
 * yet are also left out.
 *
 * Both audiences are included, since the member is logged in. Dismissals
 * are looked up for this member only.
 */
export async function getBannerHistoryForUser(
  dbOrTx: ReadDb,
  userId: string,
  now: Date = new Date(),
): Promise<BannerHistoryEntry[]> {
  const rows = await repo.listBannerHistory(dbOrTx, userId, now);

  return rows.map(({ banner, dismissedAt }) => ({
    id: banner.id,
    title: banner.title,
    body: banner.body,
    variant: banner.variant,
    postedAt: banner.startsAt ?? banner.createdAt,
    dismissedAt,
    showing: dismissedAt === null && (!banner.endsAt || banner.endsAt > now),
  }));
}
