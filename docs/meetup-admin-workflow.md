# Admin workflow: cross-posting an event to Meetup (and Facebook)

This is the durable process for keeping Meetup (and, if cross-posted, Facebook)
as a discovery listing for an event while our own site remains the actual
place people RSVP. It isn't a stopgap until something gets automated — Meetup
has no public API for creating/editing events, and per Milestone 0's
findings, API access is unlikely to ever be approved for us. Do this by hand
for every event, indefinitely.

## Meetup

1. Publish the event on our site first (`/events/:eventId`), so there's a
   real URL to link to.
2. Create or edit the corresponding Meetup event with the same title,
   date/time, and location.
3. Close Meetup's own RSVP so people can't RSVP there instead of on our site.
   Meetup has no separate "Disable RSVP" toggle — instead, open the event's
   optional **RSVP start and end times** setting and set the **RSVP end
   time** to right now (i.e. a time that's already in the past by the time
   you save). Meetup then shows the event as no longer accepting RSVPs.
4. At the top of the Meetup event's description, add a line pointing people
   to the real listing, e.g.:

   > RSVP on our website — this Meetup listing is for discovery only:
   > https://www.songwritersinseattle.com/events/:eventId

   (substitute the actual event URL).

## Facebook (if cross-posted)

Facebook has no equivalent to Meetup's "close RSVPs" trick — Going/Interested
are a core, non-removable part of Facebook's Events product, tracked
separately from any external registration link, so there's no way to fully
prevent people from clicking them instead of registering on our site. Do the
following as a best effort, and don't expect it to fully suppress
Going/Interested clicks:

1. Set our site's event URL as the event's external **Get Tickets**
   admission link.
2. Add the same "RSVP on our website, clicking Going/Interested here doesn't
   register you" notice at the top of the description, matching the Meetup
   listing's wording.
3. Accept that some people will still click Going/Interested out of habit —
   there's no setting that prevents it.
