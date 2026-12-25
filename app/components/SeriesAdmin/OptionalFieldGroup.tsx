import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { TextButton } from "~/components/ui/TextButton";

type Props = {
  /** Heading shown above the button while collapsed, e.g. "Location". */
  title: string;
  /** Lower-case noun phrase used in the button labels, e.g. "location". */
  noun: string;
  /** Whether the fields currently hold a value; if so they're always shown. */
  hasValue: boolean;
  /**
   * What the series supplies when this event leaves the fields blank, or null
   * when there's no series default (or the event has no series). Shown while
   * the fields are collapsed, so it's visible that a default exists.
   */
  seriesDefault?: ReactNode | null;
  /** Called when the user opens the fields; seed them with the series default. */
  onExpand?: () => void;
  /** Empties the fields; called when the user backs out of the override. */
  onClear: () => void;
  children: ReactNode;
};

/**
 * Keeps rarely-used optional fields (location, online join details) out of the
 * way until someone asks for them. Collapsed, it shows the series default if
 * there is one ("Override …") or just an "Add …" button.
 */
export function OptionalFieldGroup({
  title,
  noun,
  hasValue,
  seriesDefault = null,
  onExpand,
  onClear,
  children,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  if (expanded || hasValue) {
    return (
      <div className="mb-4">
        {children}
        <TextButton
          size="sm"
          onClick={() => {
            onClear();
            setExpanded(false);
          }}
        >
          {seriesDefault ? `Use the series' ${noun}` : `Remove ${noun}`}
        </TextButton>
      </div>
    );
  }

  return (
    <div className="mb-4">
      <h3 className="font-bold mb-2">{title}</h3>
      {seriesDefault && (
        <div className="mb-2 border border-gray-400 bg-gray-100 p-3 text-sm">
          <p className="font-bold">Series default</p>
          {seriesDefault}
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          onExpand?.();
          setExpanded(true);
        }}
      >
        {seriesDefault ? `Override ${noun}` : `Add ${noun}`}
      </Button>
    </div>
  );
}
