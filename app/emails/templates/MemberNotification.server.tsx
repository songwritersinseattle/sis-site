import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";
import { Quote } from "~/emails/components/Quote.server";

// Same "Hi {name}, {what happened}, [quoted text], [CTA]" shape as
// HostNotification, but addressed to any member rather than specifically an
// event's host — used by the comment-activity notifications
// (emails.server.tsx's
// sendEventCommentNotification/sendCommentReplyNotification) where the
// recipient is an attendee or a fellow thread participant, not a host.
export type MemberNotificationProps = {
  memberName: string;
  previewText: string;
  bodyLine: string;
  quote?: string;
  ctaUrl: string;
  ctaLabel: string;
};

export function MemberNotification({
  memberName,
  previewText,
  bodyLine,
  quote,
  ctaUrl,
  ctaLabel,
}: MemberNotificationProps) {
  return (
    <Layout previewText={previewText}>
      <Paragraph>Hi {memberName},</Paragraph>
      <Paragraph>{bodyLine}</Paragraph>
      {quote ? <Quote>{quote}</Quote> : null}
      <ActionButton href={ctaUrl}>{ctaLabel}</ActionButton>
      <Paragraph>Songwriters in Seattle</Paragraph>
    </Layout>
  );
}
