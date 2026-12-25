// Unlike Meetup, Facebook has no way to disable the Going/Interested
// buttons — they're a non-removable part of the Events product even when
// an external "Get Tickets" admission link is set. So the notice has to
// say "clicking Going/Interested doesn't register you" rather than
// Meetup's "RSVP closed" framing. See the Facebook caveat on #62.
const NOTICE_PREFIX =
  "**RSVP on our website — clicking Going/Interested here doesn't register you:**";

// Blank lines (not single newlines) around the URL and "---" so each
// becomes its own <p>/<hr> when rendered as markdown — see the identical
// reasoning in meetupCrossPost.ts.
export function buildFacebookCrossPost({
  title,
  description,
  eventUrl,
}: {
  title: string;
  description: string | null;
  eventUrl: string;
}): { title: string; description: string } {
  const notice = `${NOTICE_PREFIX}\n\n${eventUrl}`;

  return {
    title: `${title} [RSVP on our web site]`,
    description: description ? `${notice}\n\n---\n\n${description}` : notice,
  };
}
