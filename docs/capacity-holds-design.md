# Capacity holds and waitlist promotion

How a tier's capacity is counted, how abandoned checkouts are released, and
how the waitlist fills. Code: `app/lib/events/rsvp.server.ts`,
`capacity.server.ts`, `waitlistReconciliation.server.ts`,
`app/handlers/expire-checkout-holds.ts`, and the Stripe webhook
(`app/routes/api/stripe-webhook.ts`).

## Counting capacity

A tier's taken spots are its `confirmed` registrations plus `awaiting_payment`
registrations whose `expiresAt` hasn't passed (`countHeldSpots`). A live hold
reserves its spot exactly like a confirmed registration, so two people
checking out for the last spot can't both get one.

Every code path that checks capacity and then claims a spot (a new RSVP, a
waitlist promotion) first takes `lockTierCapacity(eventId, tierId, tx)`, a
transaction-scoped Postgres advisory lock, inside the same transaction as its
claim. Two of them can't both see the last free spot.

There are two kinds of hold:

- **Checkout hold**: 15 minutes (`CHECKOUT_HOLD_MINUTES`), created by
  `createAttendeeRsvp` for a priced tier, with a PaymentIntent for the
  attendee to complete on the page.
- **Promotion hold**: 24 hours (`PROMOTION_HOLD_HOURS`), for a waitlisted
  attendee whose saved card needs help (see below). Longer, because it's an
  async "check your email" flow.

## Releasing abandoned holds

`expire-checkout-holds.ts` runs every 5 minutes (SST `CronV2`). It finds
`awaiting_payment` registrations past `expiresAt`, best-effort cancels each
one's Stripe PaymentIntent, and marks the registration `cancelled`.

The PaymentIntent is cancelled proactively, not just ignored: otherwise an
attendee who completes payment after their hold expired would still be charged
and confirmed by the webhook for a spot that has already been given away.

After that it reconciles the waitlist of every upcoming tier that has one
(events that aren't cancelled and whose date is yesterday or later), so any
spot that is free gets filled whether or not something asked for it.

## Waitlist promotion

`reconcileWaitlist(eventId, tierId)` fills a tier's free capacity (capacity
minus held spots) from its waitlist, oldest first, and returns one result per
attendee promoted or asked to finish paying. It works from the database's
current state, so running it again, or from several places at once, does
nothing the second time. It is called from:

- `cancelRsvp` and `cancelPendingPaymentRegistration`, after the cancellation
  commits;
- the webhook's `payment_intent.payment_failed` handler;
- the manage page, when an event's tier capacity changes;
- the cron sweep, for every upcoming tier with a waitlist.

A promotion has two phases so no Stripe call happens under a lock:

1. **Claim**, in a short transaction under `lockTierCapacity`. The oldest
   eligible waitlisted registration is confirmed straight away if it's free
   (price 0, or a 100%-off coupon), or becomes an `awaiting_payment` promotion
   hold if it's priced. A priced registration with no saved card or Stripe
   customer is skipped rather than blocking everyone behind it; the UI prompts
   that attendee to add a card.
2. **Charge**, for a priced registration: an off-session PaymentIntent for the
   card saved at waitlist-join time, with the idempotency key
   `waitlist-promotion-<registrationId>` so a repeat is a replay and never a
   second charge. Success confirms the registration. A decline or an
   authentication request leaves the promotion hold in place, with a pending
   `payments` row, for the attendee to finish.

A crash between the phases leaves a promotion hold with a saved card and no
payment row. Each reconcile finishes those first, and the hold's expiry is the
backstop. Each promoted attendee is emailed by the
`sendWaitlistPromotionNotification` job (`notifyPromotions` enqueues it), which
reads the registration back and sends the email that matches its state:
confirmed (and the event's hosts are told), or asked to finish paying. A failed
send throws, so the queue retries it.

A tier with no capacity set is unlimited, so reconciling it promotes everyone
waiting.

## Resuming checkout

A promoted attendee whose charge needs help isn't on the event page when it
happens. The event loader detects an unexpired `awaiting_payment` registration
belonging to the current user and fetches its PaymentIntent's `client_secret`
from Stripe (`getResumableClientSecret`, `resumeCheckout.server.ts`), so
`CheckoutForm` renders on a plain page load. That covers a promoted attendee
arriving from the email and anyone who refreshes mid-checkout.

## The webhook and off-session declines

An off-session decline is a real Stripe-side payment failure, so Stripe also
sends `payment_intent.payment_failed` for it. The promotion deliberately left
the registration `awaiting_payment` for the resume window, so the webhook must
not cancel it. The charge's PaymentIntent is tagged with
`promotionAttempt: "true"` metadata (Stripe echoes it on every later event),
and the webhook skips its cancel-and-reconcile behavior when it's set.

`payment_intent.succeeded` needs no such guard: it only acts on a registration
that is still `awaiting_payment`.

## Rejected: lazy expiry only

Treating an expired hold as free without actively cancelling its
PaymentIntent is simpler, but a payment completed after the hold expired would
still succeed and be confirmed by the webhook while the spot may already have
gone to someone else.
