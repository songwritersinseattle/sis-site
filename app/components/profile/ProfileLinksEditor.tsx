import { move } from "@dnd-kit/helpers";
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { useState, type ReactNode } from "react";
import { TextField } from "~/components/forms/Forms";
import { Button } from "~/components/ui/Button";
import {
  platformForUrl,
  PROFILE_LINK_LABEL_MAX_LENGTH,
  PROFILE_LINK_PLATFORMS,
  PROFILE_LINK_URL_MAX_LENGTH,
  type ProfileLink,
} from "~/lib/profileLinks";
import { ProfileLinkIcon } from "./ProfileLinkIcon";

export type ProfileLinkRow = {
  /** Identifies a row while it's being edited and dragged; never saved. */
  key: string;
  url: string;
  label: string;
};

export function toProfileLinkRows(links: ProfileLink[]): ProfileLinkRow[] {
  return links.map((link, i) => ({
    key: `saved-${i}`,
    url: link.url,
    label: link.label ?? "",
  }));
}

/** The rows as the `links` value to submit (see profileLinksCodec). */
export function encodeProfileLinkRows(rows: ProfileLinkRow[]): string {
  return JSON.stringify(rows.map(({ url, label }) => ({ url, label })));
}

/**
 * The list of link rows, to add to, edit, remove from and drag into order.
 * It saves nothing itself: put it in a form that holds the rows.
 */
export function ProfileLinksEditor({
  rows,
  onChange,
}: {
  rows: ProfileLinkRow[];
  onChange: (rows: ProfileLinkRow[]) => void;
}) {
  const [nextKey, setNextKey] = useState(0);
  const update = (index: number, changes: Partial<ProfileLinkRow>) =>
    onChange(
      rows.map((row, i) => (i === index ? { ...row, ...changes } : row)),
    );

  return (
    <>
      <DragDropProvider
        onDragEnd={(event) => {
          if (event.canceled) return;
          const keys = rows.map((row) => row.key);
          const reordered = move(keys, event);
          if (reordered.every((key, i) => key === keys[i])) return;
          onChange(
            reordered.map((key) => rows.find((row) => row.key === key)!),
          );
        }}
      >
        <ul className="list-none p-0">
          {rows.map((row, index) => (
            <SortableLinkRow key={row.key} id={row.key} index={index}>
              <div className="flex items-center gap-2">
                <LinkSite url={row.url} />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="ml-auto"
                  aria-label={`Remove link ${index + 1}`}
                  onClick={() => onChange(rows.filter((_, i) => i !== index))}
                >
                  Remove
                </Button>
              </div>
              <TextField
                name={`links[${index}].url`}
                label="Web address"
                inputMode="url"
                maxLength={PROFILE_LINK_URL_MAX_LENGTH}
                placeholder="yourname.bandcamp.com, instagram.com/yourname, …"
                value={row.url}
                onChange={(e) => update(index, { url: e.target.value })}
              />
              <TextField
                name={`links[${index}].label`}
                label="Link text (optional)"
                maxLength={PROFILE_LINK_LABEL_MAX_LENGTH}
                value={row.label}
                onChange={(e) => update(index, { label: e.target.value })}
              />
            </SortableLinkRow>
          ))}
        </ul>
      </DragDropProvider>

      <Button
        type="button"
        variant="outline"
        className="mb-4"
        onClick={() => {
          onChange([...rows, { key: `new-${nextKey}`, url: "", label: "" }]);
          setNextKey(nextKey + 1);
        }}
      >
        Add a link
      </Button>
    </>
  );
}

/** The logo and name of the site an address is on. */
function LinkSite({ url }: { url: string }) {
  const platform = platformForUrl(url);
  return (
    <>
      <ProfileLinkIcon platform={platform} />
      <span className="font-bold">{PROFILE_LINK_PLATFORMS[platform].name}</span>
    </>
  );
}

function SortableLinkRow({
  id,
  index,
  children,
}: {
  id: string;
  index: number;
  children: ReactNode;
}) {
  const { ref, handleRef, isDragging } = useSortable({ id, index });

  return (
    <li
      ref={ref}
      className={`flex gap-2 border-2 border-black p-3 mb-3 ${isDragging ? "bg-gray-100 shadow-md" : "bg-white"}`}
    >
      <button
        type="button"
        ref={handleRef}
        aria-label={`Drag to reorder link ${index + 1}`}
        className="cursor-grab touch-none self-start px-1 text-gray-500 hover:text-black"
      >
        <span aria-hidden="true">⠿</span>
      </button>
      <div className="grow min-w-0">{children}</div>
    </li>
  );
}
