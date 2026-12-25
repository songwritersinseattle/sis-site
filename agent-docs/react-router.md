# React Router 7

This app uses **React Router 7 in framework mode** (SSR, Vite-based, similar to Remix).

## Type-safe routes

Every route file gets auto-generated types in `app/routes/+types/<name>.ts`. Always import and use them:

```ts
import { Route } from "./+types/my-route";

export async function loader({ params }: Route.LoaderArgs) { ... }
export async function action({ request }: Route.ActionArgs) { ... }
export function meta(_args: Route.MetaArgs) { ... }
export default function MyRoute({ loaderData }: Route.ComponentProps) { ... }
```

## Registering routes

Add new routes to `app/routes.ts` **before** the catch-all `:id` route. Use `route("path", "routes/file.tsx")` or `index(...)` for the root.

## Prerendering

Nothing is prerendered: `react-router.config.ts` has no `prerender()`. Pages and posts are database rows served by the server, and the static build is only `public/` and `assets/`.

**Don't add a folder to `public/` named like a route** (`posts`, `events`, `tag`...): SST sends every path under a top-level folder of the build to the bucket instead of the server, so the routes under that name would 404 or 403. Add the name to `STATIC_TOP_LEVEL_NAMES` in `app/lib/reservedSlugs.ts` when you add a static folder, so no page can take it either. See `agent-docs/decisions.md` (#624).

## Forms and actions

Use React Router's `<Form method="post">` (imported from `react-router`) for form submissions — **not** Radix UI's `<Form>` or a plain `<form>`, since those won't invoke the route action client-side. Read submission results with `useActionData()`.

For complex validated forms, use the Zod + TanStack Form pattern — see `agent-docs/forms.md`.
