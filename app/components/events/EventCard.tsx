import { ArrowRightIcon } from "@radix-ui/react-icons";
import { ButtonLink } from "~/components/ui/Button";
import type { LocationValue } from "~/lib/events/location";
import { formatEventDate, formatEventTime } from "~/lib/dateFormat";
import { CardShell } from "~/components/CardShell";
import { MapPinIcon } from "~/components/icons/MapPinIcon";
import { VideoCameraIcon } from "~/components/icons/VideoCameraIcon";
import {
  EVENT_CARD_DATE_LINE_CLASSNAME,
  EVENT_CARD_TITLE_CLASSNAME,
} from "~/components/events/eventCardStyles";
import EventCategoryBadge from "./EventCategoryBadge";
import { myEventStatusBadge } from "~/lib/events/rsvpStatusBadge";
import type { ViewerStanding } from "~/lib/events/publicEvents.server";
import type { CardPeople } from "~/lib/events/cardPeople.server";
import type { RosterStatus } from "~/lib/events/seriesAvailability.server";

const PLACE_CLASSNAME =
  "mt-1 flex min-w-0 items-center gap-1 text-sm text-gray-500";

type Props = {
  eventId: number;
  date: string;
  title: string;
  location: LocationValue;
  startTime?: string | null;
  attendeeCount: number;
  attendeeCapacity?: number | null;
  categoryName?: string | null;
  categoryColor?: string | null;
  imageUrl?: string | null;
  /** Where the signed-in viewer stands, if anywhere. */
  standing?: ViewerStanding;
  eventCancelled?: boolean;
  /** Has online joining details; says so where there's no location. */
  isOnline?: boolean;
  /** Hosts and the tiers that are named on cards. */
  people?: CardPeople;
  /** Set when the performer roster is full or close to it. */
  rosterStatus?: RosterStatus;
};

/** "Label: name, name". Wraps rather than truncates, so nobody is cut off. */
function NamesLine({ label, names }: { label: string; names: string[] }) {
  return (
    <p className="mt-1 text-sm text-gray-600">
      <span className="font-semibold">{label}:</span> {names.join(", ")}
    </p>
  );
}

export function EventCard({
  eventId,
  date,
  title,
  location,
  startTime,
  attendeeCount,
  attendeeCapacity,
  categoryName,
  categoryColor,
  imageUrl,
  standing,
  eventCancelled = false,
  isOnline = false,
  people,
  rosterStatus,
}: Props) {
  const badge = standing ? myEventStatusBadge(eventCancelled, standing) : null;
  const hasCounts = attendeeCount > 0 || attendeeCapacity != null;

  return (
    <CardShell
      action={
        <ButtonLink
          to={`/events/${eventId}`}
          size="sm"
          aria-label={`Details for ${title}`}
          className="inline-flex items-center gap-1.5"
        >
          Details
          <ArrowRightIcon aria-hidden />
        </ButtonLink>
      }
      imageUrl={imageUrl}
      aside={
        badge || hasCounts || rosterStatus ? (
          <>
            {badge && <p className={badge.className}>{badge.text}</p>}
            {hasCounts && (
              <p>
                {attendeeCount} going
                {attendeeCapacity != null && ` / ${attendeeCapacity}`}
              </p>
            )}
            {rosterStatus === "full" && (
              <p className="text-gray-500 font-medium">Roster full</p>
            )}
            {rosterStatus === "limited" && (
              <p className="text-amber-600 font-medium">Spots may be limited</p>
            )}
          </>
        ) : null
      }
    >
      <h3 className={EVENT_CARD_TITLE_CLASSNAME}>{title}</h3>
      <p className={EVENT_CARD_DATE_LINE_CLASSNAME}>
        {formatEventDate(date)}
        {startTime && <> · {formatEventTime(startTime)}</>}
      </p>
      {/* The tag keeps its width; the location takes what's left of the
          line, however long the venue's details are. */}
      <div className="flex items-center gap-2">
        {categoryName && (
          <span className="shrink-0">
            <EventCategoryBadge
              categoryName={categoryName}
              categoryColor={categoryColor}
            />
          </span>
        )}
        {location?.properties?.name ? (
          <p title={location.properties.name} className={PLACE_CLASSNAME}>
            <MapPinIcon aria-hidden className="shrink-0" />
            <span className="truncate">{location.properties.name}</span>
          </p>
        ) : (
          isOnline && (
            <p className={PLACE_CLASSNAME}>
              <VideoCameraIcon aria-hidden className="shrink-0" />
              <span className="truncate">Virtual event</span>
            </p>
          )
        )}
      </div>
      {people && people.hosts.length > 0 && (
        <NamesLine
          label={people.hosts.length === 1 ? "Host" : "Hosts"}
          names={people.hosts}
        />
      )}
      {people?.lineups.map((lineup) => (
        <NamesLine
          key={lineup.tierId}
          label={lineup.tierName}
          names={lineup.names}
        />
      ))}
    </CardShell>
  );
}
