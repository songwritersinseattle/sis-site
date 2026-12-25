import { asc, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { profileLinks } from "~/lib/db/schema";

export async function listLinksOfUser(db: ReadDb, userId: string) {
  return db
    .select({
      url: profileLinks.url,
      label: profileLinks.label,
    })
    .from(profileLinks)
    .where(eq(profileLinks.userId, userId))
    .orderBy(asc(profileLinks.sortOrder));
}

export async function insertLinks(
  db: DbOrTx,
  rows: (typeof profileLinks.$inferInsert)[],
) {
  await db.insert(profileLinks).values(rows);
}

export async function deleteLinksOfUser(db: DbOrTx, userId: string) {
  await db.delete(profileLinks).where(eq(profileLinks.userId, userId));
}
