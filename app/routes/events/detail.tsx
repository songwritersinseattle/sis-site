import { getBannerUrls } from "~/lib/events/banners.server";
import { eventLocalSchedule } from "~/lib/events/eventTime";
import { useEffect, useRef, useState } from "react";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";
import { Dialog } from "radix-ui";
import { Cross1Icon, ClockIcon } from "@radix-ui/react-icons";
import { hasEnded } from "~/lib/events/eventClock";
import {
  redirect,
  useActionData,
  useFetcher,
  useRevalidator,
} from "react-router";
import { readDbContext } from "~/lib/db-context";
import { type registrationTierFields } from "~/lib/db/schema";
import {
  getPublicRegistrationTiers,
  getEventTierFields,
  getEventTierFieldsForTiers,
} from "~/lib/events/tiers.server";
import {
  createAttendeeRsvp,
  getConfirmedAttendees,
  getRegistrationCounts,
  getUserRegistrations,
  getUserPendingRequest,
  updateRsvpAnswers,
  withdrawRequest,
} from "~/lib/events/rsvp.server";
import type { ConfirmedAttendee } from "~/lib/events/rsvp.server";
import {
  parseRegistrationAdditionalInfo,
  registrationAdditionalInfoSchema,
} from "~/lib/events/registrationInfo";
import {
  cancelRsvpAndNotify,
  cancelPendingPaymentRegistrationAndNotify,
} from "~/lib/events/rsvpNotifications.server";
import { startWaitlistCardSetup } from "~/lib/events/waitlistCardSetup.server";
import { startApplicationCardSetup } from "~/lib/events/applicationCardSetup.server";
import { getResumableClientSecret } from "~/lib/events/resumeCheckout.server";
import {
  capacityKey,
  getConfirmedCounts,
  getEffectiveCapacities,
  getEffectiveTierRegistrationOpen,
  getPendingRequestCounts,
} from "~/lib/events/capacity.server";
import { getEffectiveTierPrices } from "~/lib/events/pricing.server";
import { loadEvent } from "~/lib/events/loadEvent.server";
import { getEventRosters, getRosterProfiles } from "~/lib/events/roster.server";
import { PerformingSection } from "./components/PerformingSection";
import { getEventHosts } from "~/lib/events/hosts.server";
import { getAbility } from "~/lib/ability.server";
import { getEventAbility } from "~/lib/events/eventAbility.server";
import { HiddenEventNotice } from "~/components/events/HiddenEventNotice";
import {
  buildGoogleCalendarUrl,
  getEventUtcTimeRange,
} from "~/lib/events/addToCalendar";
import { handleTierApplicationAction } from "~/lib/events/tierApplicationAction.server";
import {
  createEventComment,
  getEventComments,
  countVisibleEventComments,
} from "~/lib/events/comments.server";
import { notifyCommentPosted } from "~/lib/events/commentNotifications.server";
import { submitReport } from "~/lib/reports.server";
import {
  deleteReportedComment,
  editReportedComment,
  dismissCommentReports,
  getReportSummaryForEvent,
} from "~/lib/events/commentModeration.server";
import { withdrawConfirmedRegistrationAndNotify } from "~/lib/events/applicationNotifications.server";
import {
  sendRsvpConfirmation,
  sendWaitlistNotice,
  sendHostRsvpNotification,
  notifyEventHosts,
} from "~/lib/events/emails.server";
import { userContext } from "~/lib/auth-context";
import { env } from "~/lib/env";
import { formatEventDate, formatEventTime } from "~/lib/dateFormat";
import { formatCents } from "~/lib/money";
import { LocationDisplay } from "~/components/events/LocationDisplay";
import { OnlineDetailsSection } from "~/components/events/OnlineDetailsSection";
import {
  omitOnlineDetails,
  onlineDetailsFromEffective,
} from "~/lib/events/onlineDetails";
import { Markdown } from "~/components/ui/Markdown";
import { Heading1, Heading2 } from "~/components/ui/Typography";
import { Box } from "~/components/ui/Box";
import { Button, ButtonLink } from "~/components/ui/Button";
import AddToCalendarButtons from "~/components/events/AddToCalendarButtons";
import EventApplyForm from "~/components/TierApplicationForm/EventApplyForm";
import { PendingApplicationPanel } from "~/components/events/PendingApplicationPanel";
import { ConfirmedApplicationPanel } from "./components/ConfirmedApplicationPanel";
import { RsvpButton } from "~/components/events/RsvpButton";
import { Modal } from "~/components/ui/Modal";
import { toRequestDisplay } from "~/lib/events/display";
import type { RegistrationRequestDisplay } from "~/lib/events/display";
import { TextLink } from "~/components/ui/TextLink";
import type { LocationValue } from "~/lib/events/location";
import { Route } from "./+types/detail";
import EventCategoryBadge from "~/components/events/EventCategoryBadge";
import { WhoIsComingSection } from "./components/WhoIsComingSection";
import { CheckoutForm } from "./components/CheckoutForm";
import { WaitlistCardSetupForm } from "./components/WaitlistCardSetupForm";
import { EventComments } from "./components/EventComments";
import { findCategoryById } from "~/lib/repositories/eventCategories.server";
import { findRegistrationById } from "~/lib/repositories/registrations.server";

type Section =
  | {
      kind: "apply";
      tierId: number;
      label: string;
      fields: (typeof registrationTierFields.$inferSelect)[];
      pendingRequest: RegistrationRequestDisplay | null;
      // Set once a host has accepted this tier's application and the
      // resulting roster row is still active (not cancelled) — lets the
      // button/form distinguish "you're confirmed" from "you have nothing
      // pending", which `pendingRequest` alone can't do since it only
      // tracks "pending" requests (#199). Carries the registration id so
      // the confirmed panel can offer a self-withdraw action.
      confirmedRegistration: { id: number } | null;
      registrationOpen: boolean;
      // Cents; null means free — a priced approval tier needs a card on
      // file to be charged automatically if a host accepts the
      // application (#171), same collect-now/charge-later shape as an
      // rsvp section's price/hasPaymentMethod below.
      price: number | null;
      hasPaymentMethod: boolean;
      isFull: boolean;
      isPotentiallyFull: boolean;
    }
  | {
      kind: "rsvp";
      tierId: number;
      label: string;
      count: number;
      capacity: number | null;
      price: number | null;
      // The tier's database-driven questions (#174, extending #171's
      // application-fields mechanism to plain RSVP tiers) — empty when
      // none are configured, in which case RsvpButton renders its plain
      // instant-submit/cancel UI unchanged.
      fields: (typeof registrationTierFields.$inferSelect)[];
      userRegistration: {
        id: number;
        status: string;
        hasPaymentMethod: boolean;
        // Raw (unfiltered by field role) answers, for seeding the "edit
        // RSVP" form — {} when the tier has no fields.
        answers: Record<string, string | null>;
      } | null;
      // Only set when userRegistration is an unexpired `awaiting_payment`
      // hold — lets the client render CheckoutForm on a fresh page load
      // (e.g. a promoted attendee arriving via email) instead of only from
      // the RSVP action's response — see #159.
      resumeClientSecret: string | null;
      attendees: ConfirmedAttendee[];
      registrationOpen: boolean;
    };

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const eventId = Number(params.eventId);
  if (isNaN(eventId)) throw new Response("Not Found", { status: 404 });

  const result = await loadEvent(eventId);
  if (!result) throw new Response("Not Found", { status: 404 });
  const { event, series, effective } = result;

  const currentUser = context.get(userContext);
  const userId = currentUser?.id ?? null;

  // A hidden (#226) event is a placeholder a host/admin is still setting
  // up — real 404 for anyone who can't manage it, same as a nonexistent
  // event, so a direct link doesn't leak that something is being planned.
  const ability = await getEventAbility(context, event.id);
  const canManage = ability.canOne("manage", "Event", { id: event.id });
  if (!event.isPublic && !canManage) {
    throw new Response("Not Found", { status: 404 });
  }

  const title = effective.title ?? "Event";
  const location = effective.location as LocationValue;
  const { start, end } = getEventUtcTimeRange(event);
  // Join details are only for confirmed attendees and hosts (#387); everyone
  // else just learns the event is online. Everything else in the loader data
  // goes through omitOnlineDetails so the link can't ride along on event /
  // series / effective.
  const onlineDetails = onlineDetailsFromEffective(effective);
  const visibleOnlineDetails =
    onlineDetails &&
    ability.canOne("read", "OnlineDetails", { eventId: event.id })
      ? onlineDetails
      : null;
  const eventPageUrl = `https://www.songwritersinseattle.com/events/${event.id}`;
  const googleCalendarUrl = buildGoogleCalendarUrl({
    title,
    start,
    end,
    details: [
      eventPageUrl,
      visibleOnlineDetails?.url && `Join: ${visibleOnlineDetails.url}`,
      visibleOnlineDetails?.instructions,
    ]
      .filter(Boolean)
      .join("\n\n"),
    location:
      location?.properties?.name ?? visibleOnlineDetails?.url ?? undefined,
  });
  const icsUrl = `/events/${event.id}/calendar.ics`;

  const category = effective.categoryId
    ? await findCategoryById(db, effective.categoryId)
    : null;
  const seriesLink =
    series && series.isPublic && series.slug && category
      ? {
          slug: series.slug,
          seriesName: series.name,
          categoryName: category.name,
        }
      : null;

  // Every public tier of this event's category splits into two flows: an
  // approval-required one gets its own "Apply to ___" section (not just the
  // single tier slugged "performer" — #171), and everything else gets a
  // plain RSVP section.
  const publicTiers = await getPublicRegistrationTiers(effective.categoryId);
  const applyTiers = publicTiers.filter((tier) => tier.requiresApproval);
  const rsvpTiers = publicTiers.filter((tier) => !tier.requiresApproval);

  // Every approval tier's database-driven application fields (#171 follow-up)
  // — what the apply form renders, and what toRequestDisplay/getEventRosters
  // resolve a pending/roster entry's name, email, and link from.
  const applyTierFields = await getEventTierFieldsForTiers(
    event.id,
    applyTiers.map((tier) => tier.id),
  );

  // Same mechanism, extended to plain RSVP tiers (#174) — what RsvpButton
  // renders as its answer-collection step.
  const rsvpTierFields = await getEventTierFieldsForTiers(
    event.id,
    rsvpTiers.map((tier) => tier.id),
  );

  // "Performing" roster list spans every approval tier too.
  const rostersByApplyTier = await Promise.all(
    applyTiers.map((tier) => getEventRosters([event.id], tier.id)),
  );
  const rosterEntries = rostersByApplyTier.flatMap(
    (rosters) => rosters.get(event.id) ?? [],
  );
  // The performing list is public, so a performer's avatar and profile link
  // only appear when their profile is visible to this viewer (logged-out
  // visitors get "public" profiles only).
  const performerProfiles = await getRosterProfiles(
    rosterEntries.map((entry) => entry.id),
    userId,
  );
  const performers = rosterEntries.map(({ id, name, url }) => ({
    id,
    name,
    url,
    profile: performerProfiles.get(id) ?? null,
  }));

  // Any other public, non-approval tier for this event's category (e.g. an
  // "Attendee" tier) gets a plain RSVP flow alongside the apply-to-perform
  // ones above.
  const counts =
    rsvpTiers.length > 0 ? await getRegistrationCounts(event.id) : {};
  // Also feeds the apply-tier loop below (confirmedRegistration) — not just
  // rsvp tiers, so this can't gate on rsvpTiers.length alone.
  const userRegistrations =
    userId && publicTiers.length > 0
      ? await getUserRegistrations(event.id, userId)
      : [];

  // An approval-required tier's apply section doesn't need a series at all
  // — a standalone event has its own categoryId (see the check constraint
  // on `events`) and is identified directly by eventId (EventApplyForm).
  const sections: Section[] = [];
  {
    const applyTierIds = applyTiers.map((tier) => tier.id);
    const applyPairs = applyTiers.map((tier) => ({
      eventId: event.id,
      seriesId: series?.id ?? null,
      tierId: tier.id,
    }));
    const [
      applyCapacities,
      applyConfirmedCounts,
      applyPendingCounts,
      applyPrices,
    ] = await Promise.all([
      getEffectiveCapacities(applyPairs),
      getConfirmedCounts([event.id], applyTierIds),
      getPendingRequestCounts([event.id], applyTierIds),
      getEffectiveTierPrices(applyPairs),
    ]);

    for (const tier of applyTiers) {
      const fields = applyTierFields.get(tier.id) ?? [];
      const pendingRequest = userId
        ? await getUserPendingRequest(event.id, tier.id, userId)
        : null;
      const key = capacityKey(event.id, tier.id);
      const capacity = applyCapacities.get(key) ?? null;
      const confirmed = applyConfirmedCounts.get(key) ?? 0;
      const pending = applyPendingCounts.get(key) ?? 0;
      const isFull = capacity !== null && confirmed >= capacity;
      const isPotentiallyFull =
        !isFull && capacity !== null && confirmed + pending >= capacity;
      const activeRegistration =
        userRegistrations.find(
          (r) => r.tierId === tier.id && r.status !== "cancelled",
        ) ?? null;

      sections.push({
        kind: "apply",
        tierId: tier.id,
        label: tier.name,
        fields,
        pendingRequest: pendingRequest
          ? toRequestDisplay(pendingRequest, fields)
          : null,
        confirmedRegistration: activeRegistration
          ? { id: activeRegistration.id }
          : null,
        registrationOpen:
          event.registrationOpen &&
          (await getEffectiveTierRegistrationOpen(event.id, tier.id)),
        price: applyPrices.get(key) ?? null,
        hasPaymentMethod: pendingRequest?.stripePaymentMethodId != null,
        isFull,
        isPotentiallyFull,
      });
    }
  }
  const rsvpTierPairs = rsvpTiers.map((tier) => ({
    eventId: event.id,
    seriesId: series?.id ?? null,
    tierId: tier.id,
  }));
  const rsvpCapacities = await getEffectiveCapacities(rsvpTierPairs);
  const rsvpPrices = await getEffectiveTierPrices(rsvpTierPairs);
  for (const tier of rsvpTiers) {
    // A user can have multiple historical rows per tier (each cancellation
    // leaves its row in place) — the active one, if any, is what matters.
    const userRegistration =
      userRegistrations.find(
        (r) => r.tierId === tier.id && r.status !== "cancelled",
      ) ?? null;
    // Attendee identities are only shown to logged-in members, not anonymous
    // visitors — the page itself has no auth gate, so this list is the one
    // place on it that requires a session.
    const attendees = userId
      ? await getConfirmedAttendees(event.id, tier.id, userId)
      : [];
    const isResumableHold =
      userRegistration?.status === "awaiting_payment" &&
      userRegistration.expiresAt != null &&
      userRegistration.expiresAt.getTime() > Date.now();
    const resumeClientSecret = isResumableHold
      ? await getResumableClientSecret(userRegistration!.id)
      : null;
    sections.push({
      kind: "rsvp",
      tierId: tier.id,
      label: tier.name,
      count: counts[tier.id]?.confirmed ?? 0,
      capacity: rsvpCapacities.get(capacityKey(event.id, tier.id)) ?? null,
      price: rsvpPrices.get(capacityKey(event.id, tier.id)) ?? null,
      fields: rsvpTierFields.get(tier.id) ?? [],
      userRegistration: userRegistration
        ? {
            id: userRegistration.id,
            status: userRegistration.status,
            hasPaymentMethod: userRegistration.stripePaymentMethodId != null,
            answers: parseRegistrationAdditionalInfo(
              userRegistration.additionalInfo,
            ).answers,
          }
        : null,
      resumeClientSecret,
      attendees,
      registrationOpen:
        event.registrationOpen &&
        (await getEffectiveTierRegistrationOpen(event.id, tier.id)),
    });
  }

  const hosts = await getEventHosts(event.id);
  const bannerUrl =
    (await getBannerUrls([event], "large")).get(event.id) ?? null;

  // Logged-out visitors only get a count and a login prompt (Meetup parity,
  // #478) — the thread's bodies and authors never reach their client.
  const comments = userId ? await getEventComments(event.id, userId) : [];
  const commentCount = userId
    ? comments.filter((c) => !c.hidden).length
    : await countVisibleEventComments(event.id);

  // Lets a moderator see and act on a reported comment right on the event
  // page (#144 follow-up) instead of only via /admin/events/comments — only queried
  // for moderators since it exposes report reasons and suspension status.
  const isModerator = (await getAbility(context)).canAll("manage", "Comment");
  const commentReportSummaries = isModerator
    ? Object.fromEntries(await getReportSummaryForEvent(event.id))
    : null;

  return {
    // Past events stay viewable (see /events/past) but can't be signed up
    // for or added to a calendar any more.
    hasHappened: hasEnded(event),
    event: omitOnlineDetails(event),
    series: series ? omitOnlineDetails(series) : series,
    effective: omitOnlineDetails(effective),
    bannerUrl,
    online: {
      isOnline: onlineDetails != null,
      details: visibleOnlineDetails,
    },
    performers,
    googleCalendarUrl,
    icsUrl,
    stripePublishableKey: env.STRIPE_PUBLISHABLE_KEY ?? null,
    sections,
    userId,
    seriesLink,
    category,
    canManage,
    hosts,
    comments,
    commentCount,
    isModerator,
    commentReportSummaries,
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const eventId = Number(params.eventId);
  if (isNaN(eventId)) throw new Response("Not Found", { status: 404 });

  const formData = await request.clone().formData();
  const actionType = formData.get("_action");
  const currentUser = context.get(userContext);

  if (actionType === "withdrawRequest") {
    if (!currentUser) {
      return redirect(
        `/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`,
      );
    }

    const requestId = Number(formData.get("requestId"));
    const result = await withdrawRequest(requestId, await getAbility(context));
    if ("error" in result) return result;

    return redirect(`/events/${eventId}`);
  }

  if (actionType === "withdrawConfirmedRegistration") {
    if (!currentUser) {
      return redirect(
        `/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`,
      );
    }

    const registrationId = Number(formData.get("registrationId"));
    const result = await withdrawConfirmedRegistrationAndNotify(
      registrationId,
      currentUser,
      await getAbility(context),
    );
    if ("error" in result) return result;

    return redirect(`/events/${eventId}`);
  }

  if (actionType === "comment") {
    if (!currentUser) {
      return redirect(
        `/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`,
      );
    }

    const body = String(formData.get("body") ?? "");
    const parentCommentIdRaw = formData.get("parentCommentId");
    const parentCommentId =
      typeof parentCommentIdRaw === "string" && parentCommentIdRaw !== ""
        ? Number(parentCommentIdRaw)
        : null;

    const result = await createEventComment({
      eventId,
      userId: currentUser.id,
      body,
      parentCommentId,
    });
    if ("error" in result) return result;
    await notifyCommentPosted(result.comment).catch(console.error);
    return { comment: result.comment };
  }

  if (actionType === "reportComment") {
    if (!currentUser) return { error: "Not authorized" };
    const commentId = Number(formData.get("commentId"));
    const reasonRaw = formData.get("reason");
    const reason = typeof reasonRaw === "string" ? reasonRaw : null;
    return submitReport(
      { kind: "event_comment", commentId },
      currentUser.id,
      reason,
    );
  }

  if (
    actionType === "moderateEditComment" ||
    actionType === "moderateDeleteComment" ||
    actionType === "moderateDismissReports"
  ) {
    if (
      !currentUser ||
      !(await getAbility(context)).canAll("manage", "Comment")
    ) {
      return { error: "Not authorized" };
    }
    const commentId = Number(formData.get("commentId"));
    if (actionType === "moderateDeleteComment") {
      await deleteReportedComment(commentId);
      return { ok: true };
    }
    if (actionType === "moderateDismissReports") {
      await dismissCommentReports(commentId);
      return { ok: true };
    }
    const body = String(formData.get("body") ?? "");
    return editReportedComment(commentId, body);
  }

  if (actionType === "cancelPendingPayment") {
    if (!currentUser) return { error: "Not authorized" };
    const registrationId = Number(formData.get("registrationId"));
    return cancelPendingPaymentRegistrationAndNotify(
      eventId,
      registrationId,
      await getAbility(context),
    );
  }

  // Retries card setup for an already-waitlisted registration on a priced
  // tier (#156/#158) — e.g. the attendee dismissed the setup dialog before
  // finishing it the first time. Distinct from the "rsvp" action below,
  // which can't be resubmitted once a registration already exists (the
  // unique index only allows one active row per event/tier/user).
  if (actionType === "startWaitlistCardSetup") {
    if (!currentUser) return { error: "Not authorized" };
    const registrationId = Number(formData.get("registrationId"));
    const result = await startWaitlistCardSetup(
      registrationId,
      await getAbility(context),
    );
    if ("error" in result) return result;
    return {
      waitlistCardSetup: {
        registrationId,
        clientSecret: result.clientSecret,
        setupIntentId: result.setupIntentId,
      },
    };
  }

  // Same retry as startWaitlistCardSetup above, for an applicant to a
  // priced, approval-required tier who dismissed the card-setup dialog
  // before finishing it (#171).
  if (actionType === "startApplicationCardSetup") {
    if (!currentUser) return { error: "Not authorized" };
    const requestId = Number(formData.get("requestId"));
    const result = await startApplicationCardSetup(
      requestId,
      await getAbility(context),
    );
    if ("error" in result) return result;
    return {
      applicationCardSetup: {
        requestId,
        clientSecret: result.clientSecret,
        setupIntentId: result.setupIntentId,
      },
    };
  }

  // Edits the answers on an already-active RSVP (#174) — RsvpButton's "edit
  // or cancel" dialog for a tier with fields configured.
  if (actionType === "updateRsvpAnswers") {
    if (!currentUser) return { error: "Not authorized" };
    const registrationId = Number(formData.get("registrationId"));

    const reg = await findRegistrationById(db, registrationId);
    if (!reg) return { error: "Registration not found" };
    const fields = await getEventTierFields(reg.eventId, reg.tierId);
    const answers = parseRsvpAnswersField(formData);
    const missing = missingRequiredAnswerErrors(fields, answers);
    if (missing.length > 0) return { error: missing.join(", ") };

    const result = await updateRsvpAnswers(
      registrationId,
      await getAbility(context),
      answers,
    );
    if ("error" in result) return result;
    return { updatedRsvpAnswers: true };
  }

  if (actionType === "rsvp" || actionType === "cancelRsvp") {
    if (!currentUser) {
      return redirect(
        `/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`,
      );
    }

    if (actionType === "cancelRsvp") {
      const registrationId = Number(formData.get("registrationId"));
      const result = await cancelRsvpAndNotify(
        eventId,
        registrationId,
        currentUser,
        await getAbility(context),
      );
      if ("error" in result) return result;

      return redirect(`/events/${eventId}`);
    }

    // actionType === "rsvp"
    const loaded = await loadEvent(eventId);
    if (!loaded) throw new Response("Not Found", { status: 404 });
    const { event, series, effective } = loaded;

    if (hasEnded(event)) {
      return { error: "This event has already taken place" };
    }

    // Re-validate the submitted tier server-side — a public, non-approval
    // tier is the only kind that's safe to self-confirm into. Without this,
    // a crafted request could bypass the performer-approval flow entirely.
    const tierId = Number(formData.get("tierId"));
    const publicTiers = await getPublicRegistrationTiers(effective.categoryId);
    const tier = publicTiers.find(
      (t) => t.id === tierId && !t.requiresApproval,
    );
    if (!tier) return { error: "RSVPs not configured" };

    const fields = await getEventTierFields(event.id, tier.id);
    const answers = parseRsvpAnswersField(formData);
    const missing = missingRequiredAnswerErrors(fields, answers);
    if (missing.length > 0) return { error: missing.join(", ") };

    const result = await createAttendeeRsvp(
      eventId,
      tier.id,
      currentUser.id,
      series?.id ?? null,
      undefined,
      answers,
    );
    if ("error" in result) return result;

    // A priced tier: nothing to notify yet — the webhook confirms once
    // payment actually succeeds. Hand the client secret back so the route
    // component can render the embedded checkout form, instead of the
    // redirect the other branches take.
    if ("status" in result && result.status === "awaiting_payment") {
      return { awaitingPayment: result };
    }

    // A priced tier's waitlist needs a card on file to charge automatically
    // on promotion (#156/#158) — same "hand the client secret back, no
    // redirect" treatment as awaiting_payment above, just for a SetupIntent
    // instead of a PaymentIntent.
    if (
      "status" in result &&
      result.status === "waitlisted" &&
      result.requiresCard
    ) {
      const cardSetup = await startWaitlistCardSetup(
        result.registrationId,
        await getAbility(context),
      );
      if ("error" in cardSetup) return cardSetup;
      return {
        waitlistCardSetup: {
          registrationId: result.registrationId,
          clientSecret: cardSetup.clientSecret,
          setupIntentId: cardSetup.setupIntentId,
        },
      };
    }

    const rsvpStatus = "status" in result ? result.status : "confirmed";
    await (
      rsvpStatus === "waitlisted"
        ? sendWaitlistNotice(currentUser, event, series ?? null)
        : sendRsvpConfirmation(currentUser, event, series ?? null)
    ).catch(console.error);
    await notifyEventHosts(eventId, "hostRsvp", (host) =>
      sendHostRsvpNotification(
        host,
        currentUser,
        event,
        series ?? null,
        rsvpStatus,
      ),
    ).catch(console.error);
    return redirect(`/events/${eventId}`);
  }

  // No recognized _action — this is the apply-to-perform form submission.
  if (!currentUser) {
    return redirect(
      `/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`,
    );
  }
  return handleTierApplicationAction(
    request,
    currentUser.id,
    await getAbility(context),
  );
}

// Some legacy host_image_url values in the database are the literal
// string "null" rather than a real NULL — treat those as absent.
function isRealUrl(value: string | null | undefined): value is string {
  return Boolean(value) && value !== "null";
}

/**
 * Parses the `answers` hidden field RsvpButton submits (JSON-stringified,
 * same shape jsonOrEmptyCodec uses elsewhere) — malformed or absent input
 * degrades to `{}` rather than throwing, so a garbled submission surfaces as
 * an ordinary "required" validation error below instead of a 500.
 */
function parseRsvpAnswersField(
  formData: FormData,
): Record<string, string | null> {
  const raw = formData.get("answers");
  if (typeof raw !== "string" || raw === "") return {};
  try {
    const parsed = registrationAdditionalInfoSchema.shape.answers.safeParse(
      JSON.parse(raw),
    );
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/**
 * Same required-field check tierApplicationAction.server.ts's `answers`
 * validation uses (#171/#174) — every field the tier marks required must
 * have a non-blank answer.
 */
function missingRequiredAnswerErrors(
  fields: (typeof registrationTierFields.$inferSelect)[],
  answers: Record<string, string | null>,
): string[] {
  return fields
    .filter((f) => f.required && !answers[f.slug]?.trim())
    .map((f) => `${f.label} is required`);
}

function isRsvpSection(
  section: Section,
): section is Extract<Section, { kind: "rsvp" }> {
  return section.kind === "rsvp";
}

// A "cancelled" registration means there's nothing active to show — the
// user should see the same fresh CTA as someone who never registered.
// "awaiting_payment" counts as active too: the checkout dialog owns that
// state, so the plain CTA button shouldn't invite a second attempt.
function sectionHasActiveStatus(section: Section): boolean {
  if (section.kind === "rsvp") {
    return (
      section.userRegistration?.status === "confirmed" ||
      section.userRegistration?.status === "waitlisted" ||
      section.userRegistration?.status === "awaiting_payment"
    );
  }
  return (
    section.pendingRequest !== null || section.confirmedRegistration !== null
  );
}

function registerLabel(section: {
  label: string;
  price: number | null;
}): string {
  return section.price
    ? `Register as ${section.label} — ${formatCents(section.price)}`
    : `Register as ${section.label}`;
}

// When an event has just one registration tier, "Registration closed" reads
// fine on its own. With more than one, a visitor seeing it on the Attendee
// button while Performer is still open (or vice versa) can easily mistake
// it for the whole event being closed — so name the tier once there's more
// than one to disambiguate.
function registrationClosedLabel(
  section: { label: string },
  multipleTiers: boolean,
): string {
  return multipleTiers
    ? `${section.label} registration closed`
    : "Registration closed";
}

function sectionButtonLabel(section: Section, multipleTiers: boolean): string {
  if (section.kind === "rsvp") {
    if (section.userRegistration?.status === "confirmed") {
      return "✓ You're going";
    }
    if (section.userRegistration?.status === "waitlisted") {
      return "On the waitlist";
    }
    if (section.userRegistration?.status === "awaiting_payment") {
      // Clickable and actionable, not just a status line: opening the
      // dialog resumes the actual Payment Element (#159) when there's a
      // still-unexpired hold to resume, e.g. a promoted-from-waitlist
      // attendee arriving via email.
      return section.resumeClientSecret
        ? "Complete your payment"
        : "Payment processing…";
    }
    if (!section.registrationOpen)
      return registrationClosedLabel(section, multipleTiers);
    return registerLabel(section);
  }

  if (section.confirmedRegistration) return "✓ You're confirmed";
  if (section.pendingRequest) return "Application pending";
  if (!section.registrationOpen)
    return registrationClosedLabel(section, multipleTiers);
  return registerLabel(section);
}

// Once a user already has something active (a confirmed/waitlisted RSVP, or
// a pending application), registration closing later shouldn't hide their
// ability to view/cancel it — the closed state only applies to new signups.
function sectionIsClosedForNewSignups(section: Section): boolean {
  return !section.registrationOpen && !sectionHasActiveStatus(section);
}

type SectionContentProps = {
  section: Section;
  event: { id: number };
  userId: string | null;
  cardSetupFetcher: ReturnType<typeof useFetcher<typeof action>>;
};

function SectionContent({
  section,
  event,
  userId,
  cardSetupFetcher,
}: SectionContentProps) {
  if (section.kind === "apply") {
    const tierIsPriced = section.price != null && section.price > 0;

    if (section.pendingRequest) {
      return (
        <div>
          <Heading2 className="mb-3">Apply to {section.label}</Heading2>
          <Box variant="secondary">
            <PendingApplicationPanel
              request={section.pendingRequest}
              fields={section.fields}
              eventId={event.id}
              tierIsPriced={tierIsPriced}
              hasPaymentMethod={section.hasPaymentMethod}
              cardSetupFetcher={cardSetupFetcher}
            />
          </Box>
        </div>
      );
    }

    if (section.confirmedRegistration) {
      return (
        <div>
          <Heading2 className="mb-3">Apply to {section.label}</Heading2>
          <Box variant="secondary">
            <ConfirmedApplicationPanel
              registrationId={section.confirmedRegistration.id}
              label={section.label}
              tierIsPriced={tierIsPriced}
            />
          </Box>
        </div>
      );
    }

    return (
      <div>
        <div className="flex items-center gap-3 mb-3">
          <Heading2>Apply to {section.label}</Heading2>
          <span
            className={`text-sm font-medium ${
              section.isFull
                ? "text-gray-500"
                : section.isPotentiallyFull
                  ? "text-amber-600"
                  : "text-green-600"
            }`}
          >
            {section.isFull
              ? "Roster full"
              : section.isPotentiallyFull
                ? "Spots may be limited"
                : "Spots available"}
          </span>
        </div>

        {section.isFull && (
          <div className="bg-red-200 border border-almost-black w-full p-4 mb-4">
            <strong>This date's roster is full.</strong> You're welcome to apply
            anyway — we'll reach out if a spot opens up.
          </div>
        )}

        {!section.isFull && section.isPotentiallyFull && (
          <div className="bg-yellow-100 border border-almost-black w-full p-4 mb-4">
            <strong>Spots may be limited.</strong> There are pending requests
            that could fill the remaining slots.
          </div>
        )}

        <Box variant="secondary">
          {userId ? (
            <EventApplyForm
              eventId={event.id}
              fields={section.fields}
              tierId={section.tierId}
            />
          ) : (
            <a
              href={`/login?redirect=${encodeURIComponent(`/events/${event.id}`)}`}
              className="inline-block border-2 border-black bg-black text-white px-6 py-2 font-bold hover:bg-gray-800 transition-colors"
            >
              Log in to apply
            </a>
          )}
        </Box>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-4 flex-wrap">
      <RsvpButton
        eventId={event.id}
        tierId={section.tierId}
        userId={userId}
        fields={section.fields}
        existingRegistration={section.userRegistration}
        attendeeCapacity={section.capacity}
        attendeeCount={section.count}
        tierIsPriced={section.price != null && section.price > 0}
        cardSetupFetcher={cardSetupFetcher}
      />
      {(section.count > 0 || section.capacity != null) && (
        <span className="text-sm text-gray-600">
          {section.count} going
          {section.capacity != null && ` of ${section.capacity} spots`}
        </span>
      )}
    </div>
  );
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Event Not Found" }];
  const title = loaderData.effective.title ?? "Event";
  return [
    { title: `${title} – Songwriters in Seattle` },
    { property: "og:title", content: title },
  ];
}

export default function EventDetail({ loaderData }: Route.ComponentProps) {
  const {
    hasHappened,
    event,
    effective,
    bannerUrl,
    online,
    performers,
    googleCalendarUrl,
    icsUrl,
    stripePublishableKey,
    sections,
    userId,
    seriesLink,
    category,
    canManage,
    hosts,
    comments,
    commentCount,
    isModerator,
    commentReportSummaries,
  } = loaderData;
  const schedule = eventLocalSchedule(event);

  const [openTierId, setOpenTierId] = useState<number | null>(null);
  const openSection = sections.find((s) => s.tierId === openTierId) ?? null;

  const actionData = useActionData<typeof action>();
  const cancelPendingPaymentFetcher = useFetcher();
  const cardSetupFetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const [checkout, setCheckout] = useState<{
    clientSecret: string;
    registrationId: number;
  } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const pollCountRef = useRef(0);

  // Shared by both card-collecting flows — a priced tier's waitlist
  // (#156/#158) and a priced approval-required tier's application (#171) —
  // registrationId/requestId (whichever applies) and setupIntentId let the
  // coupon-code field on this form identify which row/intent to apply a
  // code against (~/routes/api/card-setup-coupon.ts).
  const [cardSetup, setCardSetup] = useState<{
    clientSecret: string;
    setupIntentId: string;
    registrationId?: number;
    requestId?: number;
  } | null>(null);
  const [confirmingCardSetup, setConfirmingCardSetup] = useState(false);
  const cardSetupPollCountRef = useRef(0);

  const [rsvpError, setRsvpError] = useState<string | null>(null);

  useWhenChanged(actionData, (data) => {
    if (data && "error" in data) {
      setRsvpError(data.error);
    }
  });

  useWhenChanged(actionData, (data) => {
    // The extra `data.awaitingPayment &&` check (beyond the `in`
    // narrowing) works around action()'s inferred return type being too
    // large a union for TS to narrow this precisely — see the same pattern
    // below for waitlistCardSetup.
    if (data && "awaitingPayment" in data && data.awaitingPayment) {
      setCheckout({
        clientSecret: data.awaitingPayment.clientSecret,
        registrationId: data.awaitingPayment.registrationId,
      });
    }
  });

  // Fed by four sources: the initial "rsvp" action (joining a priced tier's
  // waitlist for the first time) or the apply-to-perform form (applying to
  // a priced approval tier, #171) — both via actionData — and
  // cardSetupFetcher (retrying either one after an abandoned setup) — see
  // the "startWaitlistCardSetup"/"startApplicationCardSetup" action
  // branches.
  useWhenChanged(actionData, (data) => {
    if (data && "waitlistCardSetup" in data && data.waitlistCardSetup) {
      setCardSetup(data.waitlistCardSetup);
    }
  });

  useWhenChanged(actionData, (data) => {
    if (data && "applicationCardSetup" in data && data.applicationCardSetup) {
      setCardSetup(data.applicationCardSetup);
    }
  });

  useWhenChanged(cardSetupFetcher.data, (data) => {
    if (data && "waitlistCardSetup" in data && data.waitlistCardSetup) {
      setCardSetup(data.waitlistCardSetup);
    }
    if (data && "applicationCardSetup" in data && data.applicationCardSetup) {
      setCardSetup(data.applicationCardSetup);
    }
  });

  // Resumes an existing awaiting_payment hold when its dialog is opened —
  // e.g. a promoted-from-waitlist attendee arriving via email (#159), or
  // anyone who refreshed mid-checkout. Only kicks in when nothing already
  // seeded `checkout` from a fresh action response, so it never clobbers
  // an in-progress submission.
  if (
    openSection?.kind === "rsvp" &&
    openSection.userRegistration?.status === "awaiting_payment" &&
    openSection.resumeClientSecret &&
    !checkout &&
    !confirming
  ) {
    setCheckout({
      clientSecret: openSection.resumeClientSecret,
      registrationId: openSection.userRegistration.id,
    });
  }

  const checkoutRegistrationStatus =
    checkout && openSection?.kind === "rsvp"
      ? (openSection.userRegistration?.status ?? null)
      : null;

  const MAX_POLLS = 10;
  const POLL_INTERVAL_MS = 2000;

  useEffect(() => {
    if (!confirming) return;
    if (
      checkoutRegistrationStatus !== "awaiting_payment" ||
      pollCountRef.current >= MAX_POLLS
    ) {
      // Either the webhook resolved it (confirmed, or cancelled on failure)
      // or we've given up polling — either way, drop back to the normal
      // section view, which still shows "Payment processing…" if it's
      // genuinely still unresolved.
      setConfirming(false);
      setCheckout(null);
      return;
    }
    const timer = setTimeout(() => {
      pollCountRef.current += 1;
      revalidator.revalidate();
    }, POLL_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [confirming, checkoutRegistrationStatus, revalidator]);

  const cardSetupHasPaymentMethod =
    cardSetup && openSection
      ? openSection.kind === "rsvp"
        ? (openSection.userRegistration?.hasPaymentMethod ?? false)
        : openSection.hasPaymentMethod
      : false;

  useEffect(() => {
    if (!confirmingCardSetup) return;
    if (
      cardSetupHasPaymentMethod ||
      cardSetupPollCountRef.current >= MAX_POLLS
    ) {
      // Either the webhook recorded the payment method, or we've given up
      // polling — either way, drop back to the normal section view, which
      // still shows "add a card" if it's genuinely still unresolved.
      setConfirmingCardSetup(false);
      setCardSetup(null);
      return;
    }
    const timer = setTimeout(() => {
      cardSetupPollCountRef.current += 1;
      revalidator.revalidate();
    }, POLL_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [confirmingCardSetup, cardSetupHasPaymentMethod, revalidator]);

  function handleDialogOpenChange(open: boolean) {
    if (open) return;
    if (checkout && !confirming) {
      // Payment was never actually submitted — cancel the hold. Once
      // submitted, let the webhook decide the outcome instead of racing to
      // cancel a payment that may have already gone through.
      cancelPendingPaymentFetcher.submit(
        {
          _action: "cancelPendingPayment",
          registrationId: String(checkout.registrationId),
        },
        { method: "post" },
      );
    }
    // Dismissing card setup needs no cleanup call — unlike a payment hold,
    // an unconfirmed SetupIntent isn't reserving anything, so the attendee
    // just stays waitlisted with no card on file until they retry.
    setCheckout(null);
    setConfirming(false);
    setCardSetup(null);
    setConfirmingCardSetup(false);
    setRsvpError(null);
    pollCountRef.current = 0;
    cardSetupPollCountRef.current = 0;
    setOpenTierId(null);
  }

  const title = effective.title ?? "Event";
  const location = effective.location as LocationValue;
  const statusBadge =
    event.status === "cancelled" ? (
      <span className="text-red-600 font-medium">(Cancelled)</span>
    ) : event.status === "rescheduled" ? (
      <span className="text-yellow-700 font-medium">(Rescheduled)</span>
    ) : null;

  return (
    <div className="max-w-2xl space-y-8">
      {!event.isPublic && <HiddenEventNotice eventId={event.id} />}
      <div>
        <Box
          imageUrl={bannerUrl}
          footer={
            canManage && (
              <div className="p-2 bg-sis-red flex justify-end gap-2">
                <ButtonLink
                  to={`/events/${event.id}/manage`}
                  size="sm"
                  variant="gold"
                >
                  Edit
                </ButtonLink>
                <ButtonLink
                  to={`/events/${event.id}/manage/check-in`}
                  size="sm"
                  variant="gold"
                >
                  Check-in
                </ButtonLink>
              </div>
            )
          }
        >
          <Heading1>
            {title} {statusBadge}
          </Heading1>
          {category && (
            <EventCategoryBadge
              categoryName={category.name}
              categoryColor={category.color}
            />
          )}
          <p className="text-gray-600 mt-2">
            {formatEventDate(schedule.date)} ·{" "}
            {formatEventTime(schedule.startTime)} –{" "}
            {formatEventTime(schedule.endTime)}
          </p>
          {seriesLink && (
            <p className="mt-1">
              <TextLink to={`/series/${seriesLink.slug}`}>
                Part of the {seriesLink.seriesName}{" "}
                {seriesLink.categoryName.toLowerCase()} series
              </TextLink>
            </p>
          )}
        </Box>
        <div className="mt-4 flex flex-wrap gap-3">
          {!hasHappened && (
            <AddToCalendarButtons
              googleCalendarUrl={googleCalendarUrl}
              icsUrl={icsUrl}
            />
          )}
          {event.status !== "cancelled" &&
            !hasHappened &&
            sections.map((section) => (
              <Button
                key={section.tierId}
                type="button"
                disabled={sectionIsClosedForNewSignups(section)}
                onClick={() => {
                  setRsvpError(null);
                  setOpenTierId(section.tierId);
                }}
                className={
                  sectionHasActiveStatus(section)
                    ? "bg-gray-600 hover:bg-gray-500"
                    : "bg-sis-red hover:bg-sis-red/80"
                }
              >
                {sectionButtonLabel(section, sections.length > 1)}
              </Button>
            ))}
        </div>
        {hasHappened && (
          <Box variant="warning">
            <div className="flex items-start gap-3">
              <ClockIcon
                aria-hidden
                className="mt-0.5 h-5 w-5 shrink-0 text-yellow-700"
              />
              <p>
                This event has already taken place.{" "}
                <TextLink to="/events/upcoming">See upcoming events</TextLink>
              </p>
            </div>
          </Box>
        )}
      </div>

      {effective.description && <Markdown content={effective.description} />}

      <OnlineDetailsSection
        isOnline={online.isOnline}
        details={online.details}
      />

      {location && <LocationDisplay location={location} />}

      {hosts.length > 0 && (
        <div className="space-y-4">
          <Heading2 className="mb-3">
            {hosts.length === 1 ? `Host: ${hosts[0].name}` : "Hosts"}
          </Heading2>
          {hosts.map((host) => (
            <div key={host.userId} className="flow-root">
              {hosts.length > 1 && <p className="font-bold">{host.name}</p>}
              {isRealUrl(host.image) && (
                <img
                  src={host.image}
                  alt={host.name}
                  className="float-left w-24 h-24 object-cover border-2 border-black mr-4 mb-2"
                />
              )}
              {host.bio && (
                <Markdown content={host.bio} className="clear-none" />
              )}
            </div>
          ))}
        </div>
      )}

      <PerformingSection performers={performers} />

      <WhoIsComingSection
        sections={sections.filter(isRsvpSection)}
        userId={userId}
        eventId={event.id}
      />

      <EventComments
        eventId={event.id}
        comments={comments}
        commentCount={commentCount}
        userId={userId}
        isModerator={isModerator}
        commentReportSummaries={commentReportSummaries}
        commentsEnabled={event.commentsEnabled}
      />

      <Modal
        open={openSection !== null}
        onOpenChange={handleDialogOpenChange}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto"
      >
        <Dialog.Close
          aria-label="Close"
          className="absolute top-4 right-4 hover:cursor-pointer"
        >
          <Cross1Icon className="w-5 h-5" />
        </Dialog.Close>
        <Dialog.Title className="font-serif text-xl font-bold mb-4">
          {openSection?.label}
        </Dialog.Title>
        {confirming ? (
          <p className="text-green-700 font-medium">
            Payment received! Confirming your registration — this usually takes
            just a few seconds…
          </p>
        ) : confirmingCardSetup ? (
          <p className="text-green-700 font-medium">
            Card saved! Just a few seconds while we confirm it…
          </p>
        ) : checkout ? (
          <CheckoutForm
            clientSecret={checkout.clientSecret}
            registrationId={checkout.registrationId}
            stripePublishableKey={stripePublishableKey!}
            eventId={event.id}
            onSubmitted={() => setConfirming(true)}
            onCancel={() => handleDialogOpenChange(false)}
          />
        ) : cardSetup ? (
          <>
            <p className="text-sm text-gray-600 mb-4">
              {openSection?.kind === "apply"
                ? "Save a card and we'll charge it automatically if your application is accepted."
                : "You're on the waitlist. Save a card and we'll charge it automatically if a spot opens up."}
            </p>
            <WaitlistCardSetupForm
              clientSecret={cardSetup.clientSecret}
              setupIntentId={cardSetup.setupIntentId}
              registrationId={cardSetup.registrationId}
              requestId={cardSetup.requestId}
              stripePublishableKey={stripePublishableKey!}
              eventId={event.id}
              onSubmitted={() => setConfirmingCardSetup(true)}
              onCancel={() => handleDialogOpenChange(false)}
            />
          </>
        ) : (
          openSection && (
            <>
              {openSection.kind === "rsvp" && rsvpError && (
                <p className="text-red-600 text-sm mb-3">⚠ {rsvpError}</p>
              )}
              <SectionContent
                section={openSection}
                event={event}
                userId={userId}
                cardSetupFetcher={cardSetupFetcher}
              />
            </>
          )
        )}
      </Modal>
    </div>
  );
}
