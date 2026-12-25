import { buildMeetupCrossPost } from "~/lib/events/meetupCrossPost";
import { renderMarkdown } from "~/lib/markdown";
import { CopyField } from "~/components/ui/CopyField";
import { TextInput } from "~/components/forms/Forms";

type Props = {
  title: string;
  description: string | null;
  eventUrl: string;
};

export function MeetupCrossPostSection({
  title,
  description,
  eventUrl,
}: Props) {
  const copy = buildMeetupCrossPost({ title, description, eventUrl });
  const descriptionHtml = renderMarkdown(copy.description);

  return (
    <div className="space-y-4">
      <p className="text-gray-600">
        Meetup has no API we can post through, so this is copy/paste text for a
        listing you create by hand. After pasting these in:
      </p>
      <ol className="list-decimal list-inside space-y-1 text-gray-600">
        <li>Set the event date/time/location/photo.</li>
        <li>
          Set RSVP start and end times to close RSVPs immediately — there's no
          separate &ldquo;Disable RSVP&rdquo; toggle, so set the end time to
          right now.
        </li>
        <li>Publish.</li>
      </ol>

      <CopyField label="Title" plainText={copy.title}>
        <TextInput
          readOnly
          value={copy.title}
          onFocus={(e) => e.currentTarget.select()}
          className="text-sm font-mono"
        />
      </CopyField>

      <CopyField
        label="Description"
        plainText={copy.description}
        html={descriptionHtml}
      >
        <div
          className="prose max-w-none border-2 border-black bg-white px-3 py-2 max-h-40 overflow-y-auto"
          // Paste target here is Meetup's rich-text editor, not our own
          // markdown source, so this shows what actually gets pasted
          // (Copy below reads text/html off this same rendered output)
          // rather than the raw "**bold**"-style markdown. Scrollable and
          // height-capped since the point of this box is the Copy button,
          // not reading the whole description in place.
          dangerouslySetInnerHTML={{ __html: descriptionHtml }}
        />
      </CopyField>
    </div>
  );
}
