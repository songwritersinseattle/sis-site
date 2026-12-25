import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";

export type WaitlistNoticeProps = {
  userName: string;
  eventTitle: string;
  dateStr: string;
};

export function WaitlistNotice({
  userName,
  eventTitle,
  dateStr,
}: WaitlistNoticeProps) {
  return (
    <Layout previewText={`You're on the waitlist for ${eventTitle}`}>
      <Paragraph>Hi {userName},</Paragraph>
      <Paragraph>
        {eventTitle} is currently full, so you've been added to the waitlist.
      </Paragraph>
      <Paragraph>Date: {dateStr}</Paragraph>
      <Paragraph>
        We'll email you if a spot opens up. You can cancel your waitlist spot at
        any time by visiting:
      </Paragraph>
      <ActionButton href="https://www.songwritersinseattle.com/events">
        View my RSVPs
      </ActionButton>
      <Paragraph>Songwriters in Seattle</Paragraph>
    </Layout>
  );
}
