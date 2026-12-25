import { TextAnchor } from "~/components/ui/TextAnchor";
import type { PublishedPage } from "~/lib/pages.server";

function PageTableOfContents({ page }: { page: PublishedPage }) {
  return (
    <nav
      aria-label="Table of contents"
      className="mb-8 border-b-2 border-black pb-8"
    >
      <h1 className="font-serif text-3xl font-bold mb-6">{page.title}</h1>
      <ul className="list-disc pl-5">
        {page.headings.map((heading) => (
          <li key={heading.id}>
            <TextAnchor href={`#${heading.id}`}>
              {/* The FAQ writes its headings as "Q: question". */}
              {heading.text.replace(/^Q: /, "")}
            </TextAnchor>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * A page's body, with its table of contents when it has one. The public page
 * route and the admin's preview both render this, so they can't drift.
 */
export function PageContent({ page }: { page: PublishedPage }) {
  return (
    <div className="mb-10">
      {page.showTableOfContents && page.headings.length > 0 && (
        <PageTableOfContents page={page} />
      )}
      <div
        className="prose prose-lg max-w-none"
        dangerouslySetInnerHTML={{ __html: page.html }}
      />
    </div>
  );
}
