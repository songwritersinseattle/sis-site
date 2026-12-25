import { Link, Text } from "@react-email/components";
import { isHttpUrl, type OnlineDetails } from "~/lib/events/onlineDetails";

/**
 * How to join a virtual or hybrid event (#387). Only ever passed to emails
 * that go to someone with a confirmed registration; renders nothing for an
 * in-person event.
 */
export function OnlineDetailsBlock({
  details,
}: {
  details?: OnlineDetails | null;
}) {
  if (!details) return null;

  return (
    <>
      <Text className="font-sans-serif text-almost-black font-bold">
        Join online
      </Text>
      {details.url && isHttpUrl(details.url) && (
        <Text className="font-sans-serif text-almost-black">
          <Link href={details.url}>{details.url}</Link>
        </Text>
      )}
      {details.instructions && (
        <Text
          className="font-sans-serif text-almost-black"
          style={{ whiteSpace: "pre-line" }}
        >
          {details.instructions}
        </Text>
      )}
    </>
  );
}
