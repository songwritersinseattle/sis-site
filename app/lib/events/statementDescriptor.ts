// The account's configured shortened statement descriptor (Stripe Dashboard
// -> Settings -> Business details) is "SIS". Stripe computes the full card
// statement descriptor as "{prefix}* {suffix}", capped at 22 characters
// total — see https://docs.stripe.com/get-started/account/statement-descriptors#dynamic.
// The "* " Stripe inserts is always 2 of those characters, so this is what's
// left over for the event title.
const MAX_SUFFIX_LENGTH = 22 - "SIS".length - 2;

// Stripe rejects a statement_descriptor_suffix containing any of these.
const DISALLOWED_CHARACTERS = /[<>\\'"*]/g;

/**
 * Turns an event title into a Stripe `statement_descriptor_suffix` — e.g.
 * "Play With a Drummer" -> "PLAY WITH A DRUMMER" — so a member's card
 * statement reads "SIS* PLAY WITH A DRUMMER" instead of just the account's
 * default descriptor. Truncated to fit Stripe's 22-character total limit
 * alongside the "SIS" prefix, and returns undefined for a title that has
 * nothing left after stripping disallowed characters (Stripe requires the
 * suffix to contain at least one letter).
 */
export function eventTitleStatementDescriptorSuffix(
  title: string,
): string | undefined {
  const cleaned = title
    .toUpperCase()
    .replace(DISALLOWED_CHARACTERS, "")
    .trim()
    .slice(0, MAX_SUFFIX_LENGTH)
    .trim();

  return /[A-Z]/.test(cleaned) ? cleaned : undefined;
}
