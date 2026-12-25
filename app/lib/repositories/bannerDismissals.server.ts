import { and, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { bannerDismissals } from "~/lib/db/schema";

export async function findDismissal(
  db: ReadDb,
  bannerId: number,
  userId: string,
) {
  return db.query.bannerDismissals.findFirst({
    where: and(
      eq(bannerDismissals.bannerId, bannerId),
      eq(bannerDismissals.userId, userId),
    ),
    columns: { bannerId: true },
  });
}

export async function countDismissalsOfBanner(db: ReadDb, bannerId: number) {
  return db.$count(bannerDismissals, eq(bannerDismissals.bannerId, bannerId));
}

export async function insertDismissal(
  db: DbOrTx,
  values: typeof bannerDismissals.$inferInsert,
) {
  await db.insert(bannerDismissals).values(values);
}
