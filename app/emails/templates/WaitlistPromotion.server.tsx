import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { OnlineDetailsBlock } from "~/emails/components/OnlineDetails.server";
import { Paragraph } from "~/emails/components/Paragraph.server";
import type { OnlineDetails } from "~/lib/events/onlineDetails";

export type WaitlistPromotionProps = {
  attendeeName: string;
  eventTitle: string;
  dateStr: string;
  onlineDetails?: OnlineDetails | null;
  chargeLine: string | null;
};

export function WaitlistPromotion({
  attendeeName,
  eventTitle,
  dateStr,
  chargeLine,
  onlineDetails,
}: WaitlistPromotionProps) {
  return (
    <Layout previewText={`You're off the waitlist for ${eventTitle}`}>
      <Paragraph>Hi {attendeeName},</Paragraph>
      <Paragraph>
        A spot opened up and you're now confirmed for: {eventTitle}
      </Paragraph>
      <Paragraph>Date: {dateStr}</Paragraph>
      <OnlineDetailsBlock details={onlineDetails} />
      {chargeLine ? <Paragraph>{chargeLine}</Paragraph> : null}
      <Paragraph>You can cancel your RSVP at any time by visiting:</Paragraph>
      <ActionButton href="https://www.songwritersinseattle.com/events">
        View my RSVPs
      </ActionButton>
      <Paragraph>
        See you there!
        <br />
        Songwriters in Seattle
      </Paragraph>
    </Layout>
  );
}
