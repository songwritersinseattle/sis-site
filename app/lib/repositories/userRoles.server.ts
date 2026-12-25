import { eq, inArray } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { userRoles, user } from "~/lib/db/schema";

export async function listRolesOfUser(db: ReadDb, userId: string) {
  return db
    .select({ role: userRoles.role })
    .from(userRoles)
    .where(eq(userRoles.userId, userId));
}

/** Everyone holding the role, with how to reach them. */
export async function listHoldersOfRole(
  db: ReadDb,
  role: (typeof userRoles.$inferSelect)["role"],
) {
  return db.query.userRoles.findMany({
    with: { user: { columns: { id: true, name: true, email: true } } },
    where: eq(userRoles.role, role),
  });
}

export async function insertRoles(
  db: DbOrTx,
  rows: (typeof userRoles.$inferInsert)[],
) {
  await db.insert(userRoles).values(rows);
}

export async function deleteRolesOfUser(db: DbOrTx, userId: string) {
  await db.delete(userRoles).where(eq(userRoles.userId, userId));
}

/** For a query on `user`: true where the user holds any of these roles. */
export function userHasAnyRoleCondition(
  db: ReadDb,
  roles: (typeof userRoles.$inferSelect)["role"][],
) {
  return inArray(
    user.id,
    db
      .select({ id: userRoles.userId })
      .from(userRoles)
      .where(inArray(userRoles.role, roles)),
  );
}
