import { useState } from "react";
import { useFetcher } from "react-router";
import { CalendarIcon, Cross2Icon } from "@radix-ui/react-icons";
import { Popover } from "radix-ui";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { TextInput } from "~/components/forms/Forms";
import { TextButton } from "~/components/ui/TextButton";
import { GoogleIcon } from "~/components/icons/GoogleIcon";
import { externalLinkProps, LinkLabel } from "~/lib/external-link";

// Matches the white/bordered pill LoginUI.tsx uses for "Log in with Google".
const SUBSCRIBE_BUTTON_CLASSNAME =
  "inline-flex items-center gap-2 bg-white border-gray-400 border-2 px-4 py-2 rounded-2xl hover:bg-gray-100 hover:cursor-pointer";

type Props = {
  feedUrl: string | null;
};

const TOKEN_ACTION = "/api/calendar-feed-token";

// The `webcal:` scheme is what tells Apple Calendar, Outlook, and most other
// desktop/mobile calendar apps to open their "subscribe to this calendar"
// flow instead of just downloading the file once.
function webcalSubscribeUrl(feedUrl: string): string {
  return feedUrl.replace(/^https?:\/\//, "webcal://");
}

// Google Calendar's "subscribe by URL" trick — https://calendar.google.com/calendar/render?cid=<url>
// adds the feed as a synced calendar rather than importing a one-off event.
// The cid value must itself be a webcal:// URL — passing the plain https://
// URL here makes Google's fetch validation fail with "Unable to add
// calendar. Check the URL," even though the feed is served over HTTPS.
function googleCalendarSubscribeUrl(feedUrl: string): string {
  return `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcalSubscribeUrl(feedUrl))}`;
}

/**
 * A "Subscribe" button whose popover holds the member's private calendar feed
 * link, so it takes no room on the page until asked for.
 */
export function CalendarFeedSubscribe({ feedUrl }: Props) {
  const fetcher = useFetcher();
  const [copied, setCopied] = useState(false);
  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);
  const busy = fetcher.state !== "idle";

  async function handleCopy() {
    if (!feedUrl) return;
    await navigator.clipboard.writeText(feedUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleRegenerate() {
    await fetcher.submit(
      { _action: "regenerateCalendarFeedToken" },
      { method: "post", action: TOKEN_ACTION },
    );
  }

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="inline-flex items-center gap-2"
        >
          <CalendarIcon aria-hidden />
          Subscribe
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          aria-labelledby="calendar-feed-heading"
          className="z-50 w-[26rem] max-w-[calc(100vw-1rem)] max-h-(--radix-popover-content-available-height) overflow-y-auto border-2 border-black rounded-lg bg-white p-4 shadow-lg space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <h2 id="calendar-feed-heading" className="font-serif text-lg">
              Subscribe to your calendar
            </h2>
            <Popover.Close
              aria-label="Close"
              className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-gray-200"
            >
              <Cross2Icon aria-hidden />
            </Popover.Close>
          </div>
          <p className="text-sm text-gray-600">
            Get a private link you can add to Google Calendar, Apple Calendar,
            or Outlook, so your RSVP&rsquo;d events always stay up to date.
          </p>
          {feedUrl ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <a
                  href={googleCalendarSubscribeUrl(feedUrl)}
                  {...externalLinkProps(googleCalendarSubscribeUrl(feedUrl))}
                  className={SUBSCRIBE_BUTTON_CLASSNAME}
                >
                  <GoogleIcon />
                  <LinkLabel href={googleCalendarSubscribeUrl(feedUrl)}>
                    Subscribe on Google Calendar
                  </LinkLabel>
                </a>
                <a
                  href={webcalSubscribeUrl(feedUrl)}
                  className={SUBSCRIBE_BUTTON_CLASSNAME}
                >
                  <CalendarIcon />
                  Subscribe with Apple/Outlook Calendar
                </a>
              </div>
              <div className="flex gap-2">
                <TextInput
                  readOnly
                  value={feedUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="text-sm"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={handleCopy}
                  className="shrink-0"
                >
                  {copied ? "Copied!" : "Copy link"}
                </Button>
              </div>
              <TextButton
                disabled={busy}
                onClick={() => setConfirmingRegenerate(true)}
                size="sm"
                className="text-gray-600"
              >
                Regenerate link
              </TextButton>
              <ConfirmDialog
                open={confirmingRegenerate}
                onOpenChange={setConfirmingRegenerate}
                title="Regenerate your calendar link?"
                description="Your current link will stop working immediately. Any calendar app you've already subscribed with — Google Calendar, Apple Calendar, Outlook, or otherwise — will need the new link to keep seeing your events."
                confirmLabel="Regenerate"
                destructive
                onConfirm={handleRegenerate}
              />
            </div>
          ) : (
            <fetcher.Form method="post" action={TOKEN_ACTION}>
              <input
                type="hidden"
                name="_action"
                value="generateCalendarFeedToken"
              />
              <Button type="submit" size="sm" disabled={busy}>
                Get calendar link
              </Button>
            </fetcher.Form>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
