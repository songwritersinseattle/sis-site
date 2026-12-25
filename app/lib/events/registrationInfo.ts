import { z } from "zod";

/**
 * The shape of registrationRequests.additionalInfo. Written by the public
 * apply flow (tierApplicationAction) and the admin manual-add flow
 * (addManualPerformer); read wherever rosters or requests are displayed.
 *
 * `answers` holds the applicant's response to each of the applied tier's
 * database-driven registrationTierFields, keyed by field slug — the apply
 * form's fields (including what to call the applicant and how to reach
 * them) are entirely admin-configurable per tier, not a fixed set the app
 * hardcodes. `preferredDate` is system-computed, not an applicant answer,
 * so it lives alongside `answers` rather than inside it.
 */
export const registrationAdditionalInfoSchema = z.object({
  answers: z.record(z.string(), z.string().nullable()),
  preferredDate: z.string().optional(),
});

export type RegistrationAdditionalInfo = z.infer<
  typeof registrationAdditionalInfoSchema
>;

/**
 * Reads tolerate two shapes: today's `{ answers, preferredDate }`, and a
 * legacy blob written before tier application fields existed — a flat
 * `{ artistName, email, contactName, artistURL, anythingElse, preferredDate }`
 * with no `answers` key at all. The migration that introduced
 * registrationTierFields seeded every existing approval-required tier with
 * fields using those exact same slugs (see
 * drizzle/0019_add_registration_tier_fields.sql), so treating a legacy
 * blob's non-system keys as its answers map renders old requests correctly
 * with no data migration needed. A blob that doesn't parse at all degrades
 * to `{ answers: {} }` rather than throwing on display.
 *
 * Either shape may also carry a leftover `akismetSpamScore` from when the
 * apply flow ran every submission through Akismet (removed once production
 * data showed it wasn't catching anything a host wasn't already rejecting
 * on its own merits) — pulled out here so it doesn't fall into a legacy
 * blob's answers map instead of being dropped.
 */
export function parseRegistrationAdditionalInfo(
  value: unknown,
): RegistrationAdditionalInfo {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const {
    answers,
    preferredDate,
    akismetSpamScore: _akismetSpamScore,
    ...legacyAnswers
  } = raw;

  const result = registrationAdditionalInfoSchema.safeParse({
    answers:
      answers && typeof answers === "object" && !Array.isArray(answers)
        ? answers
        : legacyAnswers,
    preferredDate,
  });
  return result.success ? result.data : { answers: {} };
}

export type TierFieldRole = "name" | "email" | "url" | null;

/** The subset of a registrationTierFields row the functions below need. */
export type TierFieldLike = {
  slug: string;
  label: string;
  role: TierFieldRole;
};

export type ResolvedApplicantIdentity = {
  name: string;
  email: string;
  url: string | null;
};

/**
 * Turns an applicant-typed link into something safe to put in an href, or
 * null when it can't be. Applicants often type a bare domain ("example.com",
 * "www.example.com/band") with no scheme, which a browser would treat as a
 * relative path, so those get "https://" added. Anything that isn't an
 * http(s) link to a dotted hostname — other schemes like "javascript:" or
 * "mailto:", free text like "my website", a lone word — comes back null
 * rather than being rendered as a broken or unsafe link.
 */
export function normalizeWebUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  let candidate: string;
  if (/^https?:\/\//i.test(trimmed)) {
    candidate = trimmed;
  } else if (/^[a-z][a-z\d+.-]*:(?!\d)/i.test(trimmed)) {
    // Some other scheme (javascript:, mailto:, data:, ftp://...). A host with
    // a port, "example.com:8080", has a digit after the colon and falls
    // through to get https:// added below.
    return null;
  } else {
    candidate = `https://${trimmed.replace(/^\/\//, "")}`;
  }

  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    // The text as typed (plus the added scheme), not url.href, so a link that
    // was already valid isn't rewritten (no added trailing slash, etc).
    return candidate;
  } catch {
    return null;
  }
}

/** The bare hostname of a normalized link, for display ("www." dropped). */
export function displayHost(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

/**
 * Resolves an applicant's display name, contact email, and (optional) link
 * from a tier's field definitions and the answers actually given —
 * whichever fields the admin marked with each role, not a fixed slug. "—"
 * for name/email when the tier has no such field configured, or the
 * applicant left it blank; roster/admin displays and host-contact emails
 * all go through this rather than assuming specific field names.
 */
export function resolveApplicantIdentity(
  fields: TierFieldLike[],
  answers: Record<string, string | null>,
): ResolvedApplicantIdentity {
  const byRole = (role: "name" | "email" | "url") =>
    fields.find((f) => f.role === role);
  const nameField = byRole("name");
  const emailField = byRole("email");
  const urlField = byRole("url");
  return {
    name: (nameField && answers[nameField.slug]) || "—",
    email: (emailField && answers[emailField.slug]) || "—",
    url: urlField ? normalizeWebUrl(answers[urlField.slug]) : null,
  };
}

export type AnswerDisplay = {
  slug: string;
  label: string;
  value: string | null;
};

/**
 * Every answer worth showing in a generic Q&A list — every field except
 * the ones {@link resolveApplicantIdentity} already surfaces on their own
 * (name/email/url), in the tier's configured order.
 */
export function answersForDisplay(
  fields: TierFieldLike[],
  answers: Record<string, string | null>,
): AnswerDisplay[] {
  return fields
    .filter((f) => f.role === null)
    .map((f) => ({
      slug: f.slug,
      label: f.label,
      value: answers[f.slug] ?? null,
    }));
}
