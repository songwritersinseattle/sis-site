import type { AppAbility } from "~/lib/abilities";
import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { errors } from "~/lib/errors";
import { db, type DbOrTx } from "~/lib/db";
import { type ClassifiedStatus } from "~/lib/db/schema";
import {
  getClassifiedAdPhotos,
  type ClassifiedAdPhoto,
} from "~/lib/classifieds.server";
import { enqueueNewMessageNotifications } from "~/lib/messageNotifications.server";
import { isUserRestricted } from "~/lib/userRestrictions.server";
import {
  findConversationWithAd,
  insertConversation,
  listAdsOfConversations,
} from "~/lib/repositories/conversations.server";
import {
  findConversationWithExactly,
  findParticipant,
  insertParticipants,
  listConversationIdsOfUser,
  listConversationIdsOfUserAboutAd,
  listOtherParticipantsWithNames,
  listParticipants,
  listParticipantsWithMessages,
} from "~/lib/repositories/conversationParticipants.server";
import {
  insertMessage,
  listLastMessages,
  listUnreadConversationIds,
  listUnreadMessageIds,
} from "~/lib/repositories/messages.server";
import { insertReads } from "~/lib/repositories/messageReads.server";

const MESSAGING_SUSPENDED_ERROR =
  "Your ability to send messages has been suspended.";

/**
 * Shared by startConversationWithMessage and sendMessageToConversation
 * below, always called after (never inside) their transaction — enqueueing
 * is a network call, and doing it once the message is actually committed
 * avoids holding either transaction open across it. Same catch-and-report
 * shape as profile.tsx's enqueueListmonkSync calls: awaited so this
 * function's caller can't return before the enqueue attempt finishes, but
 * never throws, so a queue hiccup can't turn a successfully-sent message
 * into a failed request.
 */
async function notifyNewMessage(
  conversationId: number,
  messageId: number,
  senderUserId: string,
): Promise<void> {
  await enqueueNewMessageNotifications(
    conversationId,
    messageId,
    senderUserId,
  ).catch((e) => {
    errors.report(e, { tags: { area: "newMessageNotification" } });
    console.error(e);
  });
}

/**
 * Finds the existing conversation whose participants are exactly this set
 * of users — no more, no fewer — if one exists. Used to make starting a
 * conversation with the same member(s) again idempotent, reusing the
 * existing thread instead of splitting it across duplicate conversation
 * rows. Works for any participant count, so it's ready for a future group
 * thread as-is; only `startConversationWithMessage` below is hardcoded to
 * two parties today (#194's group-messaging support has no UI yet).
 *
 * `classifiedAdId` picks which of the pair's threads: null is their general
 * thread, an id is the one about that classified ad (#205), so responses to
 * an ad stay out of general conversation.
 *
 * Exported for messages/new.tsx (#340), which needs to redirect straight to
 * an already-existing conversation instead of showing its not-yet-started
 * composer for a pair that's actually already messaged before.
 */
export async function findConversationWithParticipants(
  userIds: string[],
  { classifiedAdId = null }: { classifiedAdId?: number | null } = {},
  dbOrTx: DbOrTx = db,
): Promise<number | null> {
  if (userIds.length === 0) return null;

  // Narrow to conversations the first user is actually in (and that are
  // about the right ad) before grouping, so this doesn't scan every row in
  // the table.
  const candidateRows = await listConversationIdsOfUserAboutAd(
    dbOrTx,
    userIds[0],
    classifiedAdId,
  );
  const candidateIds = candidateRows.map((r) => r.conversationId);
  if (candidateIds.length === 0) return null;

  // A conversation's participant set equals userIds exactly when its total
  // participant count matches userIds.length AND every one of those rows'
  // userId is in userIds — the unique(conversationId, userId) constraint
  // rules out a duplicate row letting a smaller actual set fake that count.
  const match = await findConversationWithExactly(
    dbOrTx,
    candidateIds,
    userIds,
  );

  return match?.conversationId ?? null;
}

export type StartConversationResult =
  { conversationId: number; messageId: number } | { error: string };

/**
 * Starts (or reuses) a two-party conversation and sends the first message —
 * backs the "Message" button on a member's public profile page (#196), and,
 * with `classifiedAdId`, a response to a classified ad (#205), which gets
 * its own thread per ad.
 * Wrapped in one transaction so a conversation is never left without its
 * opening message, and so a concurrent find-or-create from the same sender
 * stays serialized against itself rather than racing to create two
 * conversations for the same pair.
 */
export async function startConversationWithMessage(
  senderUserId: string,
  recipientUserId: string,
  body: string,
  { classifiedAdId = null }: { classifiedAdId?: number | null } = {},
  dbOrTx: DbOrTx = db,
): Promise<StartConversationResult> {
  const trimmedBody = body.trim();
  if (!trimmedBody) return { error: "Message can't be empty" };
  if (senderUserId === recipientUserId) {
    return { error: "You can't message yourself" };
  }
  if (await isUserRestricted(senderUserId, "messaging", dbOrTx)) {
    return { error: MESSAGING_SUSPENDED_ERROR };
  }

  const result = await dbOrTx.transaction(async (tx) => {
    let conversationId = await findConversationWithParticipants(
      [senderUserId, recipientUserId],
      { classifiedAdId },
      tx,
    );

    let senderParticipantId: number;
    if (conversationId === null) {
      const conversation = await insertConversation(tx, { classifiedAdId });
      conversationId = conversation.id;

      const participants = await insertParticipants(tx, [
        { conversationId, userId: senderUserId },
        { conversationId, userId: recipientUserId },
      ]);
      senderParticipantId = participants.find(
        (p) => p.userId === senderUserId,
      )!.id;
    } else {
      const senderParticipant = await findParticipant(
        tx,
        conversationId,
        senderUserId,
      );
      senderParticipantId = senderParticipant!.id;
    }

    const message = await insertMessage(tx, {
      senderParticipantId,
      body: trimmedBody,
    });

    return { conversationId, messageId: message.id };
  });

  await notifyNewMessage(result.conversationId, result.messageId, senderUserId);
  return result;
}

/**
 * Conversation ids in which `userId` has at least one unread message (sent
 * by someone else, with no messageReads row for their own participant row
 * in that conversation). Shared by `getConversationsForUser` (the inbox
 * listing) and `getUnreadConversationCountForUser` (the nav badge, #197) so
 * "unread" only has one definition to keep in sync.
 */
async function getUnreadConversationIds(
  userId: string,
  dbOrTx: DbOrTx,
): Promise<number[]> {
  const rows = await listUnreadConversationIds(dbOrTx, userId);

  return rows.map((r) => r.conversationId);
}

/**
 * The number of conversations (not messages) with at least one unread
 * message — backs the unread-count badge in the nav bar. One conversation
 * with five unread messages counts as 1, matching the per-conversation
 * (not per-message) unread indicator the inbox listing already shows.
 */
export async function getUnreadConversationCountForUser(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<number> {
  const unreadConversationIds = await getUnreadConversationIds(userId, dbOrTx);
  return unreadConversationIds.length;
}

/** The classified ad a conversation is about, if it still exists. */
export type ConversationClassifiedAd = { id: number; title: string };

export type ConversationSummary = {
  conversationId: number;
  classifiedAd: ConversationClassifiedAd | null;
  otherParticipants: { userId: string; name: string; image: string | null }[];
  lastMessage: { body: string; createdAt: Date; senderIsSelf: boolean } | null;
  hasUnread: boolean;
};

/**
 * Lists a member's conversations for the inbox view (#197), most-recently-
 * active first, with an unread indicator per conversation. "Active" is
 * driven by the latest message's createdAt rather than conversations.updatedAt
 * (which only changes if that row is ever updated directly — starting or
 * replying to a conversation never touches it).
 */
export async function getConversationsForUser(
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<ConversationSummary[]> {
  const viewerParticipantRows = await listConversationIdsOfUser(dbOrTx, userId);
  if (viewerParticipantRows.length === 0) return [];

  const conversationIds = viewerParticipantRows.map((r) => r.conversationId);

  const [otherParticipantRows, lastMessageRows, unreadConversationIds, adRows] =
    await Promise.all([
      listOtherParticipantsWithNames(dbOrTx, conversationIds, userId),
      listLastMessages(dbOrTx, conversationIds),
      getUnreadConversationIds(userId, dbOrTx),
      listAdsOfConversations(dbOrTx, conversationIds),
    ]);

  const adByConversation = new Map(
    adRows.map((r) => [r.conversationId, { id: r.adId, title: r.title }]),
  );

  const photos = await getUserPhotoUrls(
    otherParticipantRows.map((row) => row.userId),
    dbOrTx,
  );

  const otherParticipantsByConversation = new Map<
    number,
    ConversationSummary["otherParticipants"]
  >();
  for (const row of otherParticipantRows) {
    const list = otherParticipantsByConversation.get(row.conversationId) ?? [];
    list.push({
      userId: row.userId,
      ...row.user,
      image: photos.get(row.userId) ?? null,
    });
    otherParticipantsByConversation.set(row.conversationId, list);
  }

  const lastMessageByConversation = new Map(
    lastMessageRows.map((r) => [
      r.conversationId,
      {
        body: r.body,
        createdAt: r.createdAt,
        senderIsSelf: r.senderUserId === userId,
      },
    ]),
  );

  const unreadConversationIdSet = new Set(unreadConversationIds);

  return conversationIds
    .map((conversationId): ConversationSummary => ({
      conversationId,
      classifiedAd: adByConversation.get(conversationId) ?? null,
      otherParticipants:
        otherParticipantsByConversation.get(conversationId) ?? [],
      lastMessage: lastMessageByConversation.get(conversationId) ?? null,
      hasUnread: unreadConversationIdSet.has(conversationId),
    }))
    .sort((a, b) => {
      const aTime = a.lastMessage?.createdAt.getTime() ?? 0;
      const bTime = b.lastMessage?.createdAt.getTime() ?? 0;
      return bTime - aTime;
    });
}

/**
 * `userId`'s participant row in the conversation, only if `ability` lets them
 * `action` it: a conversation is its participants', so the record checked is
 * the list of who they are. Null for a missing conversation too, so a
 * non-participant can't tell one exists.
 */
async function getParticipantId(
  conversationId: number,
  userId: string,
  ability: AppAbility,
  action: "read" | "update",
  dbOrTx: DbOrTx,
): Promise<number | null> {
  const participants = await listParticipants(dbOrTx, conversationId);
  const allowed = ability.canOne(action, "Conversation", {
    participantUserIds: participants.map((participant) => participant.userId),
  });
  if (!allowed) return null;
  return participants.find((p) => p.userId === userId)?.id ?? null;
}

export type ConversationMessage = {
  id: number;
  body: string;
  createdAt: Date;
  senderUserId: string;
  senderName: string;
  senderImage: string | null;
  senderIsSelf: boolean;
};

/** The ad a thread is about, in full, for showing alongside the thread. */
export type ConversationClassifiedAdDetail = ConversationClassifiedAd & {
  images: ClassifiedAdPhoto[];
  description: string;
  status: ClassifiedStatus;
  categoryName: string;
  createdAt: Date;
};

export type ConversationDetail = {
  conversationId: number;
  classifiedAd: ConversationClassifiedAdDetail | null;
  otherParticipants: { userId: string; name: string; image: string | null }[];
  messages: ConversationMessage[];
};

/**
 * A single conversation's full message history for the thread view (#198).
 * Returns null if `userId` isn't one of the conversation's participants —
 * the caller (the route loader) turns that into a 404 rather than a 403 so
 * a non-participant can't tell a conversation exists at all.
 */
export async function getConversationForParticipant(
  conversationId: number,
  userId: string,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<ConversationDetail | null> {
  const viewerParticipantId = await getParticipantId(
    conversationId,
    userId,
    ability,
    "read",
    dbOrTx,
  );
  if (viewerParticipantId === null) return null;

  // Every participant with their user and the messages they sent: together
  // that's the whole thread, and who is in it.
  const [participants, conversation] = await Promise.all([
    listParticipantsWithMessages(dbOrTx, conversationId),
    findConversationWithAd(dbOrTx, conversationId),
  ]);
  const ad = conversation?.classifiedAd ?? null;
  const photos = await getUserPhotoUrls(
    participants.map((participant) => participant.userId),
    dbOrTx,
  );

  return {
    conversationId,
    classifiedAd: ad
      ? {
          id: ad.id,
          title: ad.title,
          description: ad.description,
          status: ad.status,
          categoryName: ad.category.name,
          createdAt: ad.createdAt,
          images:
            (await getClassifiedAdPhotos([ad.id], dbOrTx)).get(ad.id) ?? [],
        }
      : null,
    otherParticipants: participants
      .filter((participant) => participant.userId !== userId)
      .map(({ userId, user }) => ({
        userId,
        ...user,
        image: photos.get(userId) ?? null,
      })),
    messages: participants
      .flatMap((participant) =>
        participant.messages.map((message) => ({
          id: message.id,
          body: message.body,
          createdAt: message.createdAt,
          senderUserId: participant.userId,
          senderName: participant.user.name,
          senderImage: photos.get(participant.userId) ?? null,
          senderIsSelf: participant.userId === userId,
        })),
      )
      // id breaks a tie between messages created in the same instant.
      .sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id,
      ),
  };
}

export type SendMessageResult = { messageId: number } | { error: string };

/**
 * Posts a reply into an existing conversation — the thread view's (#198)
 * counterpart to `startConversationWithMessage` above, which only covers a
 * conversation's opening message. Returns an error rather than throwing for
 * an empty body (mirrors `startConversationWithMessage`) or for a sender
 * who isn't a participant, since the latter can happen via a stale tab
 * after a participant is removed in some future group-thread feature.
 */
export async function sendMessageToConversation(
  conversationId: number,
  senderUserId: string,
  ability: AppAbility,
  body: string,
  dbOrTx: DbOrTx = db,
): Promise<SendMessageResult> {
  const trimmedBody = body.trim();
  if (!trimmedBody) return { error: "Message can't be empty" };
  if (await isUserRestricted(senderUserId, "messaging", dbOrTx)) {
    return { error: MESSAGING_SUSPENDED_ERROR };
  }

  const senderParticipantId = await getParticipantId(
    conversationId,
    senderUserId,
    ability,
    "update",
    dbOrTx,
  );
  if (senderParticipantId === null) {
    return { error: "You're not a participant in this conversation" };
  }

  const message = await insertMessage(dbOrTx, {
    senderParticipantId,
    body: trimmedBody,
  });

  await notifyNewMessage(conversationId, message.id, senderUserId);
  return { messageId: message.id };
}

/**
 * Marks every message in `conversationId` that `userId` hasn't yet read as
 * read — called from the thread view's (#198) loader each time it's
 * visited. Only inserts messageReads rows for messages confirmed unread by
 * the query above rather than using onConflictDoNothing, so a genuine
 * unique-constraint violation (e.g. a real bug double-inserting a read
 * receipt) still surfaces instead of being silently swallowed.
 */
export async function markConversationRead(
  conversationId: number,
  userId: string,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  const viewerParticipantId = await getParticipantId(
    conversationId,
    userId,
    ability,
    "read",
    dbOrTx,
  );
  if (viewerParticipantId === null) return;

  const unreadMessages = await listUnreadMessageIds(
    dbOrTx,
    conversationId,
    userId,
    viewerParticipantId,
  );
  if (unreadMessages.length === 0) return;

  await insertReads(
    dbOrTx,
    unreadMessages.map((message) => ({
      messageId: message.id,
      participantId: viewerParticipantId,
    })),
  );
}
