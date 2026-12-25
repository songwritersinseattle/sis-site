import { Img } from "@react-email/components";
import { ActionButton } from "~/emails/components/ActionButton.server";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";
import { Quote } from "~/emails/components/Quote.server";

// Distinct from MemberNotification (a generic "here's what happened, here's
// a quote, here's a button" shape used by the comment-activity
// notifications) because a new-event announcement is the one place a
// member decides whether to attend from the email alone, with no other
// context already in front of them — so it carries the event's own detail
// (date, location, hosts, a description excerpt) rather than just a single
// bodyLine.
export type NewEventAnnouncementProps = {
  memberName: string;
  eventTitle: string;
  dateStr: string;
  locationName: string | null;
  hostNames: string[];
  descriptionExcerpt: string | null;
  imageUrl: string | null;
  ctaUrl: string;
};

export function NewEventAnnouncement({
  memberName,
  eventTitle,
  dateStr,
  locationName,
  hostNames,
  descriptionExcerpt,
  imageUrl,
  ctaUrl,
}: NewEventAnnouncementProps) {
  return (
    <Layout previewText={`New event: ${eventTitle}`}>
      {imageUrl && (
        <Img src={imageUrl} alt="" className="mb-4 w-full object-cover" />
      )}
      <Paragraph>Hi {memberName},</Paragraph>
      <Paragraph>A new event was just posted: {eventTitle}</Paragraph>
      <Paragraph>Date: {dateStr}</Paragraph>
      {locationName ? <Paragraph>Location: {locationName}</Paragraph> : null}
      {hostNames.length > 0 ? (
        <Paragraph>
          {hostNames.length === 1
            ? `Host: ${hostNames[0]}`
            : `Hosts: ${hostNames.join(", ")}`}
        </Paragraph>
      ) : null}
      {descriptionExcerpt ? <Quote>{descriptionExcerpt}</Quote> : null}
      <ActionButton href={ctaUrl}>View event</ActionButton>
      <Paragraph>Songwriters in Seattle</Paragraph>
    </Layout>
  );
}
