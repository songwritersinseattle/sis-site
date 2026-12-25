import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import {
  conversationParticipants,
  conversations,
  user,
  userRestrictions,
} from "~/lib/db/schema";

const MODERATION_COLUMNS = {
  conversationId: conversationParticipants.conversationId,
  userId: user.id,
  name: user.name,
  email: user.email,
  banned: user.banned,
  messagingRestrictionId: userRestrictions.id,
};

const inConversation = (conversationId: number, userId: string) =>
  and(
    eq(conversationParticipants.conversationId, conversationId),
    eq(conversationParticipants.userId, userId),
  );

export async function findParticipant(
  db: ReadDb,
  conversationId: number,
  userId: string,
) {
  return db.query.conversationParticipants.findFirst({
    where: inConversation(conversationId, userId),
  });
}

export async function listParticipants(db: ReadDb, conversationId: number) {
  return db
    .select({
      id: conversationParticipants.id,
      userId: conversationParticipants.userId,
    })
    .from(conversationParticipants)
    .where(eq(conversationParticipants.conversationId, conversationId));
}

export async function listParticipantUserIdsExcept(
  db: ReadDb,
  conversationId: number,
  userId: string,
) {
  return db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(
      and(
        eq(conversationParticipants.conversationId, conversationId),
        ne(conversationParticipants.userId, userId),
      ),
    );
}

export async function listConversationIdsOfUser(db: ReadDb, userId: string) {
  return db
    .select({ conversationId: conversationParticipants.conversationId })
    .from(conversationParticipants)
    .where(eq(conversationParticipants.userId, userId));
}

/** The user's conversations about this ad, or about none (null). */
export async function listConversationIdsOfUserAboutAd(
  db: ReadDb,
  userId: string,
  classifiedAdId: number | null,
) {
  return db
    .select({ conversationId: conversationParticipants.conversationId })
    .from(conversationParticipants)
    .innerJoin(
      conversations,
      eq(conversations.id, conversationParticipants.conversationId),
    )
    .where(
      and(
        eq(conversationParticipants.userId, userId),
        classifiedAdId === null
          ? isNull(conversations.classifiedAdId)
          : eq(conversations.classifiedAdId, classifiedAdId),
      ),
    );
}

/** One of these conversations whose participants are exactly `userIds`. */
export async function findConversationWithExactly(
  db: ReadDb,
  conversationIds: number[],
  userIds: string[],
) {
  const [match] = await db
    .select({ conversationId: conversationParticipants.conversationId })
    .from(conversationParticipants)
    .where(inArray(conversationParticipants.conversationId, conversationIds))
    .groupBy(conversationParticipants.conversationId)
    .having(
      sql`count(*) = ${userIds.length} and count(*) filter (where ${inArray(conversationParticipants.userId, userIds)}) = ${userIds.length}`,
    );
  return match;
}

export async function listOtherParticipantsWithNames(
  db: ReadDb,
  conversationIds: number[],
  userId: string,
) {
  return db.query.conversationParticipants.findMany({
    with: { user: { columns: { name: true } } },
    where: and(
      inArray(conversationParticipants.conversationId, conversationIds),
      ne(conversationParticipants.userId, userId),
    ),
  });
}

/** Each participant with their name and the messages they sent. */
export async function listParticipantsWithMessages(
  db: ReadDb,
  conversationId: number,
) {
  return db.query.conversationParticipants.findMany({
    where: eq(conversationParticipants.conversationId, conversationId),
    with: {
      user: { columns: { name: true } },
      messages: true,
    },
  });
}

/** Participants with contact details and any messaging suspension. */
export async function listParticipantsForModeration(
  db: ReadDb,
  conversationIds: number[],
) {
  return db
    .select(MODERATION_COLUMNS)
    .from(conversationParticipants)
    .innerJoin(user, eq(conversationParticipants.userId, user.id))
    .leftJoin(
      userRestrictions,
      and(
        eq(userRestrictions.userId, user.id),
        eq(userRestrictions.restriction, "messaging"),
      ),
    )
    .where(inArray(conversationParticipants.conversationId, conversationIds));
}

export async function insertParticipants(
  db: DbOrTx,
  rows: (typeof conversationParticipants.$inferInsert)[],
) {
  return db.insert(conversationParticipants).values(rows).returning({
    id: conversationParticipants.id,
    userId: conversationParticipants.userId,
  });
}
