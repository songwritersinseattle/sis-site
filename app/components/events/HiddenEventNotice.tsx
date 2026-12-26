import { EyeNoneIcon } from "@radix-ui/react-icons";
import { Box } from "../ui/Box";
import { TextLink } from "../ui/TextLink";

/**
 * Shown on every page of a hidden (#226) event — which only someone who can
 * manage the event can reach at all — so it's obvious the page isn't what the
 * public sees.
 */
export function HiddenEventNotice({ eventId }: { eventId: number }) {
  return (
    <Box variant="warning">
      <div className="flex items-start gap-3">
        <EyeNoneIcon
          aria-hidden
          className="mt-0.5 h-5 w-5 shrink-0 text-yellow-700"
        />
        <p>
          <strong>This event is hidden.</strong> Only you and other hosts and
          admins can see it; it isn&rsquo;t on the public site yet.{" "}
          <TextLink to={`/events/${eventId}/manage/publish`}>
            Publish this event
          </TextLink>
        </p>
      </div>
    </Box>
  );
}
