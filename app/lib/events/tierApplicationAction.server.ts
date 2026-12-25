import type { AppAbility } from "~/lib/abilities";
import { hasEnded } from "~/lib/events/eventClock";
import { createServerValidate } from "@tanstack/react-form-remix";
import { redirect } from "react-router";
import { db, type DbOrTx } from "~/lib/db";
import { registrationRequests, registrationTiers } from "~/lib/db/schema";
import {
  getApprovalTiersForCategory,
  getEventTierFields,
} from "~/lib/events/tiers.server";
import { getEffectiveTierRegistrationOpen } from "~/lib/events/capacity.server";
import { getEffectiveTierPriceForEvent } from "~/lib/events/pricing.server";
import { getUserRegistrations } from "~/lib/events/rsvp.server";
import {
  registrationAdditionalInfoSchema,
  resolveApplicantIdentity,
} from "~/lib/events/registrationInfo";
import { startApplicationCardSetup } from "~/lib/events/applicationCardSetup.server";
import {
  notifyEventReviewers,
  sendHostApplicationSubmittedNotification,
} from "~/lib/events/emails.server";
import { formStateFromError } from "~/lib/formErrors";
import { sendFormSubmissionEmail } from "~/lib/form-submissions.server";
import {
  tierApplicationFormOptions,
  tierApplicationFormSchema,
} from "~/lib/events/tierApplicationForm";
import {
  findRequestById,
  insertRequest,
  updateRequest,
} from "~/lib/repositories/registrationRequests.server";
import { findSeriesById } from "~/lib/repositories/eventSeries.server";
import { findEventById } from "~/lib/repositories/events.server";
import { listVerifiedUsersWithRole } from "~/lib/repositories/user.server";

const serverValidate = createServerValidate({
  ...tierApplicationFormOptions,
  onServerValidate: async ({ value }) => {
    // Which fields the applicant must actually fill in is tier-specific and
    // validated later in the main handler, once the target tier is resolved.
    const eventId = parseInt(value.eventId);
    if (isNaN(eventId)) return "Please choose a valid event.";
    const event = await findEventById(db, eventId);
    if (!event) return "Please choose a valid event.";
  },
});

/**
 * Shared handler for the "apply to a tier" form, posted from both
 * /showcases (the multi-series calendar picker, TierApplicationForm) and
 * /events/:id (a single event's per-tier apply section, EventApplyForm).
 * Both callers gate this behind login before calling in — a logged-in
 * identity has already passed a Turnstile check at signup, so this form
 * doesn't need its own.
 */
export async function handleTierApplicationAction(
  request: Request,
  userId: string,
  ability: AppAbility,
  dbOrTx: DbOrTx = db,
) {
  const formData = await request.formData();
  const editingRequestIdRaw = formData.get("requestId");
  const editingRequestId =
    typeof editingRequestIdRaw === "string" && editingRequestIdRaw !== ""
      ? Number(editingRequestIdRaw)
      : null;

  try {
    const validatedData = await serverValidate(formData);
    const parsedData = tierApplicationFormSchema.parse(validatedData);

    // Both callers (the multi-series calendar flow and a single event's
    // apply section) identify the event directly by id. That also covers
    // standalone events, which have no series to look a date up in.
    const event = await findEventById(dbOrTx, parseInt(parsedData.eventId));
    if (!event) throw new Response("Not Found", { status: 404 });
    const series = event.seriesId
      ? ((await findSeriesById(dbOrTx, event.seriesId)) ?? null)
      : null;

    // Applying (or editing a pending application) for an event that has
    // already happened is pointless; the event page hides the form (#370),
    // this is what actually stops a crafted request.
    if (hasEnded(event)) {
      return {
        formState: {
          errors: ["This event has already taken place."],
          values: {},
        },
      };
    }

    // A standalone event carries its own categoryId; a series-backed one
    // inherits its series' (see the check constraint on `events`).
    const categoryId = event.categoryId ?? series?.categoryId ?? null;

    // Which approval-required tier this application targets — always
    // resolved by the caller (EventApplyForm via events/detail.tsx knows the
    // specific tier a host has configured for that section; TierApplicationForm
    // via showcases.tsx resolves the series' performer tier itself, since
    // it's the only one that flow can apply to) and submitted as a hidden
    // field, never guessed here. Editing instead uses the tier the existing
    // request already belongs to — it can't be changed via an edit.
    let tier: typeof registrationTiers.$inferSelect | null = null;
    let existing: typeof registrationRequests.$inferSelect | null = null;
    if (editingRequestId !== null) {
      existing = (await findRequestById(dbOrTx, editingRequestId)) ?? null;
      if (
        !existing ||
        !ability.canOne("update", "RegistrationRequest", existing) ||
        existing.status !== "pending"
      ) {
        throw new Response("Not Found", { status: 404 });
      }
    } else {
      const tierIdRaw = formData.get("tierId");
      const tierId =
        typeof tierIdRaw === "string" && tierIdRaw !== ""
          ? Number(tierIdRaw)
          : null;
      tier =
        tierId !== null
          ? ((await getApprovalTiersForCategory(categoryId, dbOrTx)).find(
              (t) => t.id === tierId,
            ) ?? null)
          : null;
      if (!tier) {
        return {
          formState: {
            errors: ["Please choose a valid tier to apply to."],
            values: {},
          },
        };
      }

      // Editing an already-submitted application doesn't create new
      // registration pressure, so it stays allowed even after registration
      // closes — only a brand-new application is gated here.
      const tierOpen = await getEffectiveTierRegistrationOpen(
        event.id,
        tier.id,
        dbOrTx,
      );
      if (!event.registrationOpen || !tierOpen) {
        return {
          formState: {
            errors: ["Registration is closed for this date."],
            values: {},
          },
        };
      }

      // Belt-and-suspenders alongside detail.tsx's confirmedRegistration
      // check (#199): that loader check hides the apply form once a host
      // has accepted this user, but a stale page load or a direct POST
      // could still reach here. Catching it now avoids the alternative —
      // a second "pending" request that only fails later, after a card has
      // already been charged, when addPerformerToRoster's insert hits the
      // partial unique index on `registrations`.
      const existingRegistrations = await getUserRegistrations(
        event.id,
        userId,
        dbOrTx,
      );
      const alreadyRegistered = existingRegistrations.some(
        (r) => r.tierId === tier!.id && r.status !== "cancelled",
      );
      if (alreadyRegistered) {
        return {
          formState: {
            errors: ["You're already registered for this tier."],
            values: {},
          },
        };
      }
    }

    // The tier's database-driven questions (#171 follow-up) — what the
    // applicant was actually asked, used to validate required answers,
    // resolve their name/email, and normalize `answers` down to exactly the
    // slugs the tier defines (dropping anything stale/unexpected).
    const fields = await getEventTierFields(
      event.id,
      tier ? tier.id : existing!.tierId,
      dbOrTx,
    );

    const missingLabels = fields
      .filter((f) => f.required && !parsedData.answers[f.slug]?.trim())
      .map((f) => f.label);
    if (missingLabels.length > 0) {
      return {
        formState: {
          errors: missingLabels.map((label) => `${label} is required`),
          values: {},
        },
      };
    }

    const answers = Object.fromEntries(
      fields.map((f) => {
        const trimmed = parsedData.answers[f.slug]?.trim();
        return [f.slug, trimmed || null];
      }),
    );

    const { name, email } = resolveApplicantIdentity(fields, answers);
    const resolvedEmail = email === "—" ? undefined : email;

    // A priced tier needs a card on file to charge automatically if the
    // application is accepted (#171, mirroring the waitlist's #156/#158
    // collect-now/charge-later pattern). `tier` is guaranteed non-null here:
    // it's only left unset when editing, which never prices anything.
    const price =
      editingRequestId === null
        ? await getEffectiveTierPriceForEvent(event.id, tier!.id, dbOrTx)
        : null;

    const additionalInfo = registrationAdditionalInfoSchema.parse({
      answers,
      preferredDate: event.originalDate,
    });

    if (existing) {
      await updateRequest(dbOrTx, existing.id, { additionalInfo });

      // Stay on the event page (rather than redirecting) so the caller can
      // detect success via actionData and switch the modal back to the
      // non-form view — React Router revalidates the loader regardless.
      return { ok: true };
    }

    const newRequest = await insertRequest(dbOrTx, {
      eventId: event.id,
      tierId: tier!.id,
      userId,
      status: "pending",
      additionalInfo,
    });

    const admins = await listVerifiedUsersWithRole(
      dbOrTx,
      "showcase_request_admin",
    );

    if (admins.length > 0) {
      await sendFormSubmissionEmail({
        from: "SiS Showcase Request Form <showcases-noreply@songwritersinseattle.com>",
        to: admins.map((admin) => admin.email),
        cc: resolvedEmail,
        // Reflects the actual tier applied to — this stopped being just
        // "Showcase Request" once #171 generalized this action to any
        // approval-required tier, not only a showcase's performer slot.
        // `tier` is guaranteed non-null here: this whole branch is only
        // reached for a brand-new application (editing returns above).
        formName: `${tier!.name} Application`,
        data: [
          series
            ? { name: "Showcase Series", value: series.name }
            : { name: "Event", value: event.title ?? "Event" },
          { name: "Preferred Date", value: event.originalDate },
          ...fields.map((f) => ({
            name: f.label,
            value: answers[f.slug] ?? "",
          })),
        ],
      });
    }

    // Distinct audience from the showcase_request_admin email above: that
    // one reaches site-wide admins reviewing showcases, while this reaches
    // whoever can actually review this event's applications (#186) — not
    // just its hosts, since #181 can restrict or extend that beyond plain
    // hosting.
    await notifyEventReviewers(event.id, "hostApplicationSubmitted", (host) =>
      sendHostApplicationSubmittedNotification(
        host,
        { name, email },
        tier!.name,
        event,
        series,
      ),
    ).catch(console.error);

    // A priced tier: hand the client a SetupIntent to collect a card,
    // instead of the redirect below — same "no redirect, return the client
    // secret" treatment createAttendeeRsvp/detail.tsx use for a checkout or
    // waitlist card setup.
    if (price !== null && price > 0) {
      const cardSetup = await startApplicationCardSetup(
        newRequest.id,
        ability,
        dbOrTx,
      );
      if ("error" in cardSetup) {
        return { formState: { errors: [cardSetup.error], values: {} } };
      }
      return {
        applicationCardSetup: {
          requestId: newRequest.id,
          clientSecret: cardSetup.clientSecret,
          setupIntentId: cardSetup.setupIntentId,
        },
      };
    }

    return redirect("/showcase-request-submitted");
  } catch (e) {
    return { formState: formStateFromError(e) };
  }
}
