import { Link } from "react-router";
import { PersonAvatar } from "~/components/events/PersonAvatar";
import { TextLink } from "~/components/ui/TextLink";
import { Heading2 } from "~/components/ui/Typography";
import type { ConfirmedAttendee } from "~/lib/events/rsvp.server";

type RsvpSectionSummary = {
  tierId: number;
  label: string;
  count: number;
  attendees: ConfirmedAttendee[];
};

function AttendeeEntry({
  attendee,
  tierLabel,
}: {
  attendee: ConfirmedAttendee;
  tierLabel: string | null;
}) {
  const content = (
    <>
      <PersonAvatar name={attendee.name} image={attendee.image} />
      <span className="min-w-0">
        {attendee.name}
        {tierLabel && (
          <span className="text-gray-600"> &mdash; {tierLabel}</span>
        )}
      </span>
    </>
  );

  if (!attendee.profileLinkable) {
    return <span className="flex items-center gap-2">{content}</span>;
  }
  return (
    <Link
      to={`/members/${attendee.id}`}
      className="flex items-center gap-2 hover:underline"
    >
      {content}
    </Link>
  );
}

export function WhoIsComingSection({
  sections,
  userId,
  eventId,
}: {
  sections: RsvpSectionSummary[];
  userId: string | null;
  eventId: number;
}) {
  const rsvpSections = sections.filter((section) => section.count > 0);
  if (rsvpSections.length === 0) return null;

  const totalCount = rsvpSections.reduce(
    (sum, section) => sum + section.count,
    0,
  );
  // Only clutter each attendee with their tier when there's more than one
  // tier to distinguish between — a single-tier event's list stays plain.
  const showTierLabel = rsvpSections.length > 1;

  return (
    <div>
      <Heading2 className="mb-3">Who&rsquo;s Coming</Heading2>
      {userId ? (
        <ul className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {rsvpSections.flatMap((section) =>
            section.attendees.map((attendee) => (
              <li key={`${section.tierId}-${attendee.id}`}>
                <AttendeeEntry
                  attendee={attendee}
                  tierLabel={showTierLabel ? section.label : null}
                />
              </li>
            )),
          )}
        </ul>
      ) : (
        <p className="text-gray-700">
          {totalCount} {totalCount === 1 ? "person is" : "people are"} going.{" "}
          <TextLink
            to={`/login?redirect=${encodeURIComponent(`/events/${eventId}`)}`}
            className="font-semibold"
          >
            Log in to see who&rsquo;s coming
          </TextLink>
        </p>
      )}
    </div>
  );
}
