import { buildFacebookCrossPost } from "~/lib/events/facebookCrossPost";
import { renderMarkdown } from "~/lib/markdown";
import { CopyField } from "~/components/ui/CopyField";
import { TextInput } from "~/components/forms/Forms";

type Props = {
  title: string;
  description: string | null;
  eventUrl: string;
};

export function FacebookCrossPostSection({
  title,
  description,
  eventUrl,
}: Props) {
  const copy = buildFacebookCrossPost({ title, description, eventUrl });
  const descriptionHtml = renderMarkdown(copy.description);

  return (
    <div className="space-y-4">
      <p className="text-gray-600">
        Facebook has no API we can post through, so this is copy/paste text for
        a Page event you create by hand. After pasting these in:
      </p>
      <ol className="list-decimal list-inside space-y-1 text-gray-600">
        <li>Set the event date/time/location/photo.</li>
        <li>
          Paste the registration link below into the &ldquo;Get Tickets&rdquo;
          admission field. Facebook has no way to disable the Going/Interested
          buttons, so some people will still click those out of habit — the
          notice at the top of the description is the best we can do about that.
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
          // Paste target here is Facebook's rich-text editor, not our own
          // markdown source, so this shows what actually gets pasted rather
          // than the raw "**bold**"-style markdown. Scrollable and
          // height-capped since the point of this box is the Copy button,
          // not reading the whole description in place.
          dangerouslySetInnerHTML={{ __html: descriptionHtml }}
        />
      </CopyField>

      <CopyField
        label="Registration link (for &ldquo;Get Tickets&rdquo;)"
        plainText={eventUrl}
      >
        <TextInput
          readOnly
          value={eventUrl}
          onFocus={(e) => e.currentTarget.select()}
          className="text-sm font-mono"
        />
      </CopyField>
    </div>
  );
}
