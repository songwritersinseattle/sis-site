import { asc, desc, eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { registrationTierFields } from "~/lib/db/schema";

export async function listRegistrationTierFields(
  db: ReadDb,
  tierIds: number[],
) {
  return db.query.registrationTierFields.findMany({
    where: inArray(registrationTierFields.tierId, tierIds),
    orderBy: asc(registrationTierFields.sortOrder),
  });
}

export async function findMaxRegistrationTierFieldSortOrder(
  db: ReadDb,
  tierId: number,
) {
  const [last] = await db
    .select({ sortOrder: registrationTierFields.sortOrder })
    .from(registrationTierFields)
    .where(eq(registrationTierFields.tierId, tierId))
    .orderBy(desc(registrationTierFields.sortOrder))
    .limit(1);
  return last?.sortOrder ?? null;
}

export async function insertRegistrationTierFields(
  db: DbOrTx,
  rows: (typeof registrationTierFields.$inferInsert)[],
) {
  await db.insert(registrationTierFields).values(rows);
}

export async function deleteRegistrationTierField(db: DbOrTx, id: number) {
  await db
    .delete(registrationTierFields)
    .where(eq(registrationTierFields.id, id));
}
