# The CMS: pages, posts, terms and navigation

Static pages, blog posts, their tags and categories, and the site menu are rows in the database, edited in the admin. Nothing is read from files at runtime or build time. Why each piece is the way it is: `decisions.md` (the sections for #620 to #631).

## Where things are

| What                | Tables (`app/lib/db/schema.ts`) | Public read                                                                                                | Admin                                                                      |
| ------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Pages               | `pages`                         | `app/lib/pages.server.ts` (`getPublishedPage`, `renderPage`); `app/routes/page.tsx`, `app/routes/home.tsx` | `/admin/cms/pages`, `app/lib/pageAdmin.server.ts`                          |
| Posts               | `posts`, `taggings`             | `app/lib/posts.server.ts`; `/posts`, `/tag/:tag`, `/category/:category`, `/author/:author`                 | `/admin/cms/posts`, `app/lib/postAdmin.server.ts`                          |
| Tags and categories | `terms`, `taggings`             | `posts.server.ts`                                                                                          | `/admin/cms/terms`, `app/lib/termAdmin.server.ts`                          |
| Menu                | `navigation_items`              | `app/lib/navigation.server.ts` (`getNavigation`, from the root loader)                                     | `/admin/cms/navigation`, `app/lib/navigationAdmin.server.ts`               |
| History             | `content_revisions`             | none                                                                                                       | `/admin/{pages,posts}/:id/history`, `app/routes/admin/revisions.server.ts` |

Code shared by the page and post admins (slug rules, link checks, revisions) is `app/lib/contentAdmin.server.ts`, `contentSlug.ts` and `app/components/admin/`.

## Bodies are markdown

A page or post body is markdown with raw HTML allowed, rendered by `renderTrustedMarkdown` (`app/lib/trustedMarkdown.ts`) and sanitized to an allowlist. That is the whole content format: no MDX, no components, no frontmatter. Relative image paths resolve against `imageBaseUrl`: `/` for pages for pages, `/post-content/` for posts. Images and other media are not committed to the repository: older ones were moved to the uploads bucket, and their old addresses redirect there (`app/routes/legacy-media-redirect.ts`). New ones are uploaded from the editor (the toolbar's Image button, or "Upload an image" in source mode) into the CMS image library, and the body links to them by their bucket URL. Any other file (up to 100 MB) is uploaded with the File button ("Upload a file" in source mode) into the CMS file library, which inserts a link; it downloads under its own name.

The admin's editor has a rich-text mode and a Markdown source mode. Rich text holds CommonMark, pipe tables and raw HTML (kept as opaque blocks you edit in source); `markdownEditorMode` opens a body in source when rich text would change it. See "Rich-text editor: tables and raw HTML (#677)" in `decisions.md`.

Embeds are HTML in the body (an `<iframe>` for a host listed in `IFRAME_HOSTNAMES`). To allow a new host, add it there; the renderer's tests pin what survives and what is stripped.

## Permissions

Everything is a CASL ability (`agent-docs/authorization.md`). Pages, posts, terms and navigation items are subjects; each admin section's layout gates on `manage <Subject>`, and each action checks the record with `assertCanOne`. Viewing a revision and restoring it need `update` on the record.

## Things that are easy to get wrong

- **Deleting** a page the menu links to is refused (the link is `restrict` on delete), and deleting a post deletes its taggings in the same transaction. Revisions are kept on purpose and have no screen once the record is gone.
- **A revision is saved only when the title or body changes**, by the page and post save paths and by restore. Writing to `pages` or `posts` some other way skips it, so use the admin libraries.
- **Changing a slug** breaks links to the old address; the admin warns and lists what links to it; it does not add a redirect.
- **Nothing is prerendered**, so a page or post is live the moment it is saved (and a new top-level folder in `public/` named like a route would send that route to the bucket instead of the server; a CDN looking for every `/posts/:slug` as a file, for instance).
- **There is no import from files any more.** `content/`, `app/navigation.json`, the MDX loader and the import backfill are deleted (#631); the first deploy of CMS 2 filled the tables from them, and the history before that is in git.
