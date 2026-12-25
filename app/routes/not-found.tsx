// Catches any URL that doesn't match a more specific route above, including
// multi-segment paths that the single-segment `:id` CMS page route can't
// match (e.g. `/.well-known/about.php` from vulnerability scanners). Without
// this, React Router throws "No route matches URL" before any route (and
// thus our 404 handling in entry.server.tsx) gets involved, so it surfaces
// as an unhandled Lambda exception in Sentry instead of a routine 404.
export async function loader() {
  throw new Response("Not Found", { status: 404 });
}
