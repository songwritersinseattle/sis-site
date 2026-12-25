import { Heading } from "@react-email/components";
import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { OnlineDetailsBlock } from "~/emails/components/OnlineDetails.server";
import { Paragraph } from "~/emails/components/Paragraph.server";
import type { OnlineDetails } from "~/lib/events/onlineDetails";

export type RsvpConfirmationProps = {
  userName: string;
  eventTitle: string;
  dateStr: string;
  onlineDetails?: OnlineDetails | null;
};

export function RsvpConfirmation({
  userName,
  eventTitle,
  dateStr,
  onlineDetails,
}: RsvpConfirmationProps) {
  return (
    <Layout previewText={`You're confirmed for ${eventTitle}`}>
      <Paragraph>Hi {userName},</Paragraph>
      <Heading
        as="h2"
        className="font-serif text-lg font-normal text-almost-black"
      >
        You're confirmed for: {eventTitle}
      </Heading>
      <Paragraph>Date: {dateStr}</Paragraph>
      <OnlineDetailsBlock details={onlineDetails} />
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
