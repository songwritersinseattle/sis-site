import { Box } from "~/components/ui/Box";
import { Heading2 } from "~/components/ui/Typography";
import { isHttpUrl, type OnlineDetails } from "~/lib/events/onlineDetails";

type Props = {
  // The event is virtual or hybrid, whether or not the viewer may see how to join.
  isOnline: boolean;
  // Null when the viewer isn't a confirmed attendee or host.
  details: OnlineDetails | null;
};

/**
 * The "join online" panel on an event page (#387). Visitors who can't see the
 * link still learn the event is online and how to get access, without the link
 * itself ever reaching the page.
 */
export function OnlineDetailsSection({ isOnline, details }: Props) {
  if (!isOnline) return null;

  if (!details) {
    return (
      <Box variant="secondary">
        <Heading2 className="mb-2">Online event</Heading2>
        <p>
          This event takes place online. Join details appear here once
          you&rsquo;re registered.
        </p>
      </Box>
    );
  }

  return (
    <Box>
      <Heading2 className="mb-2">Join online</Heading2>
      {details.url && isHttpUrl(details.url) && (
        <p className="mb-2">
          <a
            href={details.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-sis-red underline break-all"
          >
            {details.url}
          </a>
        </p>
      )}
      {details.instructions && (
        <p className="whitespace-pre-line">{details.instructions}</p>
      )}
    </Box>
  );
}
