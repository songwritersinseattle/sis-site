import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";

export type RsvpCancellationProps = {
  userName: string;
  previewText: string;
  bodyLine: string;
  // Shared with the apply-tier withdrawal confirmation (#199) — an RSVP
  // cancellation and an accepted-application withdrawal are the same shape
  // ("Hi X, here's what changed, here's how to undo it"), just with
  // different follow-up copy (re-RSVP vs. re-apply).
  secondaryLine?: string;
  ctaLabel?: string;
  ctaHref?: string;
};

export function RsvpCancellation({
  userName,
  previewText,
  bodyLine,
  secondaryLine = "If you change your mind, you can RSVP again at:",
  ctaLabel = "View events",
  ctaHref = "https://www.songwritersinseattle.com/events",
}: RsvpCancellationProps) {
  return (
    <Layout previewText={previewText}>
      <Paragraph>Hi {userName},</Paragraph>
      <Paragraph>{bodyLine}</Paragraph>
      <Paragraph>{secondaryLine}</Paragraph>
      <ActionButton href={ctaHref}>{ctaLabel}</ActionButton>
      <Paragraph>Songwriters in Seattle</Paragraph>
    </Layout>
  );
}
