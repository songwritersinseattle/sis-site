import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";

export type WaitlistPromotionPaymentNeededProps = {
  attendeeName: string;
  eventTitle: string;
  dateStr: string;
  hoursUntilExpiry: number;
  eventUrl: string;
};

export function WaitlistPromotionPaymentNeeded({
  attendeeName,
  eventTitle,
  dateStr,
  hoursUntilExpiry,
  eventUrl,
}: WaitlistPromotionPaymentNeededProps) {
  return (
    <Layout previewText={`Action needed to keep your spot for ${eventTitle}`}>
      <Paragraph>Hi {attendeeName},</Paragraph>
      <Paragraph>A spot opened up for: {eventTitle}</Paragraph>
      <Paragraph>Date: {dateStr}</Paragraph>
      <Paragraph>
        We tried to charge the card you saved, but weren't able to complete the
        payment. Please visit the event page within {hoursUntilExpiry} hours to
        finish paying and keep your spot:
      </Paragraph>
      <ActionButton href={eventUrl}>Finish paying</ActionButton>
      <Paragraph>
        If you don't complete payment in time, the spot will go to the next
        person on the waitlist.
      </Paragraph>
      <Paragraph>Songwriters in Seattle</Paragraph>
    </Layout>
  );
}
