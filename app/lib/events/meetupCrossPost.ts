// Wording matches docs/meetup-admin-workflow.md's own notice line, so the
// generated copy and the written-out admin process stay in sync.
const NOTICE_PREFIX =
  "**RSVP on our website — this Meetup listing is for discovery only:**";

// A blank line between the notice and the URL, not a single newline, so
// each becomes its own <p> when rendered as markdown — markdown-it treats a
// lone "\n" as a soft break (a literal newline in the HTML, which browsers
// collapse to a space), not a <br>. Same reasoning for the "---" around the
// horizontal rule below it: it needs blank lines on both sides to parse as
// a thematic break rather than plain text.
export function buildMeetupCrossPost({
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
