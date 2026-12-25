import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";
import { Quote } from "~/emails/components/Quote.server";

// Shared by every host-facing activity notification
// (sendHostRsvpNotification, sendHostCancellationNotification,
// sendHostWaitlistPromotionNotification,
// sendHostApplicationSubmittedNotification,
// sendHostApplicationDecidedNotification,
// sendHostCommentNotification/sendReportedNotification in
// emails.server.tsx) — they're all "Hi {host}, {what happened}, [quoted
// text], [Date], manage this event" in shape, only the body copy, quote,
// and CTA label differ.
export type HostNotificationProps = {
  hostName: string;
  previewText: string;
  bodyLine: string;
  quote?: string;
  dateStr?: string;
  manageUrl: string;
  ctaLabel: string;
};

export function HostNotification({
  hostName,
  previewText,
  bodyLine,
  quote,
  dateStr,
  manageUrl,
  ctaLabel,
}: HostNotificationProps) {
  return (
    <Layout previewText={previewText}>
      <Paragraph>Hi {hostName},</Paragraph>
      <Paragraph>{bodyLine}</Paragraph>
      {quote ? <Quote>{quote}</Quote> : null}
      {dateStr ? <Paragraph>Date: {dateStr}</Paragraph> : null}
      <ActionButton href={manageUrl}>{ctaLabel}</ActionButton>
      <Paragraph>Songwriters in Seattle</Paragraph>
    </Layout>
  );
}
