import { and, eq } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { userRestrictions } from "~/lib/db/schema";

type Values = typeof userRestrictions.$inferInsert;

const matching = (userId: string, restriction: Values["restriction"]) =>
  and(
    eq(userRestrictions.userId, userId),
    eq(userRestrictions.restriction, restriction),
  );

export async function findRestriction(
  db: ReadDb,
  userId: string,
  restriction: Values["restriction"],
) {
  const [row] = await db
    .select({ id: userRestrictions.id })
    .from(userRestrictions)
    .where(matching(userId, restriction));
  return row;
}

export async function insertRestriction(db: DbOrTx, values: Values) {
  await db.insert(userRestrictions).values(values);
}

export async function deleteRestriction(
  db: DbOrTx,
  userId: string,
  restriction: Values["restriction"],
) {
  await db.delete(userRestrictions).where(matching(userId, restriction));
}
