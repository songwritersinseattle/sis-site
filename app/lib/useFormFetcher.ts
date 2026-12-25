import { useFetcher } from "react-router";

/**
 * What a form's action answers with: `{ ok: true }`, `{ error }`, or a
 * rejected validation under whichever key the route uses, such as
 * `{ formState }` or `{ addFieldFormState }` (see formStateFromError).
 */
type FormActionResult = Record<string, unknown>;

function errorMessages(result: FormActionResult): string[] {
  if (typeof result.error === "string") return [result.error];
  return Object.entries(result).flatMap(([key, value]) =>
    /formState$/i.test(key)
      ? ((value as { errors?: unknown[] }).errors ?? []).map(String)
      : [],
  );
}

/**
 * The fetcher for a form that saves to its route's action, plus how the last
 * save went. A fetcher's answer only ever appears on the fetcher, never in the
 * route's `actionData`, so read it from here.
 *
 * Show `errors` as they are (see FormErrors) rather than merging them into the
 * TanStack form: that keeps what was typed, and a server error merged into the
 * form leaves it invalid, so it can't be sent again.
 */
export function useFormFetcher() {
  const fetcher = useFetcher<FormActionResult>();
  const result = fetcher.state === "idle" ? fetcher.data : undefined;
  return {
    fetcher,
    result,
    saved: result?.ok === true,
    errors: result ? errorMessages(result) : [],
  };
}
