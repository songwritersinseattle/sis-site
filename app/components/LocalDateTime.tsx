import { useHydrated } from "~/lib/hooks/useHydrated";

type LocalDateTimeProps = {
  value: Date | string;
  options?: Intl.DateTimeFormatOptions;
};

const DEFAULT_OPTIONS: Intl.DateTimeFormatOptions = {
  dateStyle: "medium",
  timeStyle: "short",
};

/**
 * Renders an instant in the *viewer's* local timezone.
 *
 * SSR runs in the server's timezone (UTC), so formatting during the server
 * render would bake the wrong zone into the markup. Until hydration we render
 * an empty `<time>` (with the ISO value in `dateTime`), then fill in the
 * locally formatted text on the client.
 */
export function LocalDateTime({
  value,
  options = DEFAULT_OPTIONS,
}: LocalDateTimeProps) {
  const hydrated = useHydrated();
  const date = new Date(value);

  return (
    <time dateTime={date.toISOString()}>
      {hydrated ? date.toLocaleString("en-US", options) : null}
    </time>
  );
}
