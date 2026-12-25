import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";

// A separate <form> from AccountSetupForm, deliberately outside its
// TanStack Form instance — skipping should bypass the "Name is required"
// validation entirely rather than trigger it.
export function SkipSetupButton() {
  const fetcher = useFetcher();
  const skipping = fetcher.state !== "idle";

  return (
    <fetcher.Form method="post">
      <input type="hidden" name="_action" value="skip" />
      <Button type="submit" variant="outline" disabled={skipping}>
        {skipping ? "Skipping…" : "Skip for now"}
      </Button>
    </fetcher.Form>
  );
}
