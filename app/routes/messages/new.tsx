import { getAbility } from "~/lib/ability.server";
import { redirect } from "react-router";
import { requireAuthMiddleware } from "~/lib/auth-middleware";
import { userContext } from "~/lib/auth-context";
import { readDbContext } from "~/lib/db-context";
import { getPublicProfile } from "~/lib/users.server";
import {
  getClassifiedAdPhotos,
  getRespondableClassifiedAd,
} from "~/lib/classifieds.server";
import {
  findConversationWithParticipants,
  startConversationWithMessage,
} from "~/lib/messages.server";
import { Heading1 } from "~/components/ui/Typography";
import { TextLink } from "~/components/ui/TextLink";
import { ClassifiedAdContext } from "./components/ClassifiedAdContext";
import { MessageThread } from "./components/MessageThread";
import { Route } from "./+types/new";

export const middleware = [requireAuthMiddleware];

export function meta({ loaderData }: Route.MetaArgs) {
  const name = loaderData?.recipient.name ?? "New message";
  return [
    { title: `${name} – Messages – Songwriters in Seattle` },
    { name: "robots", content: "noindex" },
  ];
}

/**
 * Who a new message goes to, and which classified ad it's about, if any;
 * null when the viewer can't message them.
 *
 * `?ad=` (#205) is a response to a classified ad: it must be an open ad
 * posted by this recipient, and then the recipient's profileVisibility is
 * waived, since posting the ad is how they chose to be contacted. Without it
 * the profile's visibility rules apply as usual. The action runs this too,
 * with the real signed-in viewer, so a direct POST can't message someone the
 * viewer isn't entitled to.
 */
async function resolveTarget(
  request: Request,
  recipientId: string,
  context: Route.LoaderArgs["context"],
) {
  const viewer = context.get(userContext)!;
  const adParam = new URL(request.url).searchParams.get("ad");

  if (adParam === null) {
    const recipient = await getPublicProfile(
      recipientId,
      viewer,
      await getAbility(context),
    );
    return recipient ? { recipient, classifiedAd: null } : null;
  }

  const ad = await getRespondableClassifiedAd(
    adParam,
    viewer.id,
    context.get(readDbContext),
  );
  if (!ad || ad.posterId !== recipientId) return null;
  const recipient = await getPublicProfile(
    recipientId,
    viewer,
    await getAbility(context),
    undefined,
    { viaClassifiedAd: true },
  );
  return recipient
    ? {
        recipient,
        classifiedAd: {
          id: ad.id,
          title: ad.title,
          images:
            (
              await getClassifiedAdPhotos([ad.id], context.get(readDbContext))
            ).get(ad.id) ?? [],
          description: ad.description,
          status: ad.status,
          categoryName: ad.categoryName,
          createdAt: ad.createdAt,
        },
      }
    : null;
}

/**
 * The "Message" button on a member's profile page (#196, #340), and the
 * "Message about this ad" button on a classified ad (#205) — rather than a
 * separate inline form, this renders the same thread UI (MessageThread) a
 * real conversation would, for a conversation that doesn't exist yet.
 * Sending the first message actually creates it (see the action below) and
 * redirects to its real /messages/:conversationId URL, at which point this
 * route is never visited again for this pair (and ad).
 */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const viewer = context.get(userContext)!;
  if (params.userId === viewer.id) {
    throw new Response("Bad Request", { status: 400 });
  }

  const target = await resolveTarget(request, params.userId, context);
  if (!target) throw new Response("Not Found", { status: 404 });

  // Already messaged before (about this ad, if there is one) — go straight
  // to the real thread instead of showing an empty composer for a
  // conversation that already has history.
  const existingConversationId = await findConversationWithParticipants(
    [viewer.id, target.recipient.id],
    { classifiedAdId: target.classifiedAd?.id ?? null },
  );
  if (existingConversationId !== null) {
    return redirect(`/messages/${existingConversationId}`);
  }

  return target;
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const viewer = context.get(userContext)!;

  const formData = await request.formData();
  if (formData.get("_action") !== "reply") {
    throw new Response("Bad Request", { status: 400 });
  }

  const target = await resolveTarget(request, params.userId, context);
  if (!target) throw new Response("Not Found", { status: 404 });

  const body = String(formData.get("body") ?? "");
  const result = await startConversationWithMessage(
    viewer.id,
    params.userId,
    body,
    { classifiedAdId: target.classifiedAd?.id ?? null },
  );
  if ("error" in result) return result;

  return redirect(`/messages/${result.conversationId}`);
}

export default function NewConversation({ loaderData }: Route.ComponentProps) {
  const { recipient, classifiedAd } = loaderData;

  return (
    <>
      <TextLink to="/messages" size="sm">
        &larr; Back to messages
      </TextLink>
      <Heading1 className="mb-4 mt-2">{recipient.name}</Heading1>
      {classifiedAd && <ClassifiedAdContext ad={classifiedAd} />}
      <MessageThread conversation={{ messages: [] }} reportedMessageIds={[]} />
    </>
  );
}
