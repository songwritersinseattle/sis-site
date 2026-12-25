import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { DbOrTx, ReadDb } from "~/lib/db";
import {
  conversationParticipants,
  messageReads,
  messages,
  user,
} from "~/lib/db/schema";
import { alias } from "drizzle-orm/pg-core";

const sentBy = eq(conversationParticipants.id, messages.senderParticipantId);

export async function findMessageWithSender(db: ReadDb, id: number) {
  return db.query.messages.findFirst({
    where: eq(messages.id, id),
    with: { sender: { with: { user: { columns: { name: true } } } } },
  });
}

/** The message's conversation and sender. */
export async function findMessageContext(db: ReadDb, id: number) {
  const [row] = await db
    .select({
      id: messages.id,
      conversationId: conversationParticipants.conversationId,
      senderUserId: conversationParticipants.userId,
    })
    .from(messages)
    .innerJoin(conversationParticipants, sentBy)
    .where(eq(messages.id, id));
  return row;
}

export async function listMessageConversationIds(db: ReadDb, ids: number[]) {
  return db
    .select({
      id: messages.id,
      conversationId: conversationParticipants.conversationId,
    })
    .from(messages)
    .innerJoin(conversationParticipants, sentBy)
    .where(inArray(messages.id, ids));
}

/** Every message of these conversations with its sender, oldest first. */
export async function listThreadMessages(
  db: ReadDb,
  conversationIds: number[],
) {
  return (
    db
      .select({
        id: messages.id,
        conversationId: conversationParticipants.conversationId,
        body: messages.body,
        createdAt: messages.createdAt,
        senderUserId: user.id,
        senderName: user.name,
      })
      .from(messages)
      .innerJoin(conversationParticipants, sentBy)
      .innerJoin(user, eq(conversationParticipants.userId, user.id))
      .where(inArray(conversationParticipants.conversationId, conversationIds))
      // id tiebreaker for messages created in the same instant.
      .orderBy(asc(messages.createdAt), asc(messages.id))
  );
}

/** The newest message of each of these conversations. */
// DbOrTx: ReadDb has no selectDistinctOn.
export async function listLastMessages(db: DbOrTx, conversationIds: number[]) {
  return db
    .selectDistinctOn([conversationParticipants.conversationId], {
      conversationId: conversationParticipants.conversationId,
      body: messages.body,
      createdAt: messages.createdAt,
      senderUserId: conversationParticipants.userId,
    })
    .from(messages)
    .innerJoin(conversationParticipants, sentBy)
    .where(inArray(conversationParticipants.conversationId, conversationIds))
    .orderBy(conversationParticipants.conversationId, desc(messages.createdAt));
}

/**
 * Conversations where someone else sent a message that has no messageReads
 * row for the user's own participant row.
 */
export async function listUnreadConversationIds(db: ReadDb, userId: string) {
  // The viewer's own participant row, joined per conversation.
  const viewerParticipants = alias(
    conversationParticipants,
    "viewer_participants",
  );

  return db
    .selectDistinct({ conversationId: viewerParticipants.conversationId })
    .from(messages)
    .innerJoin(conversationParticipants, sentBy)
    .innerJoin(
      viewerParticipants,
      and(
        eq(
          viewerParticipants.conversationId,
          conversationParticipants.conversationId,
        ),
        eq(viewerParticipants.userId, userId),
      ),
    )
    .leftJoin(
      messageReads,
      and(
        eq(messageReads.messageId, messages.id),
        eq(messageReads.participantId, viewerParticipants.id),
      ),
    )
    .where(
      and(ne(conversationParticipants.userId, userId), isNull(messageReads.id)),
    );
}

/** Messages others sent here that this participant hasn't read. */
export async function listUnreadMessageIds(
  db: ReadDb,
  conversationId: number,
  userId: string,
  participantId: number,
) {
  return db
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(conversationParticipants, sentBy)
    .leftJoin(
      messageReads,
      and(
        eq(messageReads.messageId, messages.id),
        eq(messageReads.participantId, participantId),
      ),
    )
    .where(
      and(
        eq(conversationParticipants.conversationId, conversationId),
        ne(conversationParticipants.userId, userId),
        isNull(messageReads.id),
      ),
    );
}

export async function insertMessage(
  db: DbOrTx,
  values: typeof messages.$inferInsert,
) {
  const [message] = await db
    .insert(messages)
    .values(values)
    .returning({ id: messages.id });
  return message;
}

export async function deleteMessage(db: DbOrTx, id: number) {
  await db.delete(messages).where(eq(messages.id, id));
}
