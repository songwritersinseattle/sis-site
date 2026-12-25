import { redirect } from "react-router";
import { Route } from "./+types/edit";

// This page used to duplicate events/manage.tsx's embedded EventInfoForm
// behind admin/series-layout.tsx's strict site-admin-only gate (#290) —
// same reasoning as ../show.tsx's redirect.
export function loader({ params }: Route.LoaderArgs) {
  return redirect(`/events/${params.eventId}/manage`, 301);
}
