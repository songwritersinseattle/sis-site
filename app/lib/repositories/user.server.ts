import {
  and,
  asc,
  eq,
  exists,
  ilike,
  inArray,
  isNotNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import { account, passkey, user, userRoles } from "~/lib/db/schema";

type UserValues = typeof user.$inferInsert;
type Visibility = (typeof user.$inferSelect)["profileVisibility"];
type RoleName = (typeof userRoles.$inferSelect)["role"];

/**
 * True for a user with a way to sign in (a linked account or a passkey);
 * false for a placeholder nobody has claimed yet.
 */
export function claimedUserCondition(db: ReadDb) {
  return sql<boolean>`(${exists(
    db
      .select({ one: sql`1` })
      .from(account)
      .where(eq(account.userId, user.id)),
  )} or ${exists(
    db
      .select({ one: sql`1` })
      .from(passkey)
      .where(eq(passkey.userId, user.id)),
  )})`;
}

export async function findUserById(db: ReadDb, id: string) {
  return db.query.user.findFirst({ where: eq(user.id, id) });
}

export async function findUserByEmail(db: ReadDb, email: string) {
  return db.query.user.findFirst({ where: eq(user.email, email) });
}

/** Only the id and name, safe to send to the browser. */
export async function findUserIdAndName(db: ReadDb, id: string) {
  return db.query.user.findFirst({
    where: eq(user.id, id),
    columns: { id: true, name: true },
  });
}

export async function findUserSummary(db: ReadDb, id: string) {
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
    })
    .from(user)
    .where(eq(user.id, id))
    .limit(1);
  return row;
}

/** What a public profile page needs to decide whether it may be shown. */
export async function findProfileRow(db: ReadDb, id: string) {
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      bio: user.bio,
      profileVisibility: user.profileVisibility,
      banned: user.banned,
      claimed: claimedUserCondition(db),
    })
    .from(user)
    .where(eq(user.id, id));
  return row;
}

/** Up to `limit` users whose name or email matches, ignoring case. */
export async function searchUsersByNameOrEmail(
  db: ReadDb,
  pattern: string,
  limit: number,
) {
  return db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(or(ilike(user.name, pattern), ilike(user.email, pattern)))
    .orderBy(asc(user.name))
    .limit(limit);
}

export async function listUserBios(db: ReadDb, ids: string[]) {
  return db
    .select({ id: user.id, bio: user.bio })
    .from(user)
    .where(inArray(user.id, ids));
}

/** Which of these users are claimed, not banned, and have such a profile. */
export async function listVisibleUserIds(
  db: ReadDb,
  ids: string[],
  visibilities: Visibility[],
) {
  return db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        inArray(user.id, ids),
        inArray(user.profileVisibility, visibilities),
        eq(user.banned, false),
        claimedUserCondition(db),
      ),
    );
}

export async function listVerifiedUsersWithRole(db: ReadDb, role: RoleName) {
  const idsWithRole = db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.role, role));
  return db.query.user
    .findMany({
      where: and(inArray(user.id, idsWithRole), eq(user.emailVerified, true)),
    })
    .execute();
}

export async function listUserImages(db: ReadDb) {
  return db
    .select({ image: user.image })
    .from(user)
    .where(isNotNull(user.image));
}

export async function countUsersWhere(db: ReadDb, where: SQL | undefined) {
  return db.$count(user, where);
}

export async function listUserNamesWhere(
  db: ReadDb,
  where: SQL | undefined,
  { limit, offset }: { limit: number; offset: number },
) {
  return db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(where)
    .orderBy(asc(user.name))
    .limit(limit)
    .offset(offset);
}

export async function listUsersWithRolesWhere(
  db: ReadDb,
  where: SQL | undefined,
  orderBy: SQL[],
  { limit, offset }: { limit: number; offset: number },
) {
  return db.query.user.findMany({
    with: { roles: { columns: { role: true } } },
    where,
    orderBy,
    limit,
    offset,
  });
}

export async function updateUser(
  db: DbOrTx,
  id: string,
  values: Partial<UserValues>,
) {
  await db.update(user).set(values).where(eq(user.id, id));
}

export async function updateUsers(
  db: DbOrTx,
  ids: string[],
  values: Partial<UserValues>,
) {
  await db.update(user).set(values).where(inArray(user.id, ids));
}

export async function deleteUserById(db: DbOrTx, id: string) {
  await db.delete(user).where(eq(user.id, id));
}
