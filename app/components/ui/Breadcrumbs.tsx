import type { ReactNode } from "react";
import clsx from "clsx";
import { TextLink } from "~/components/ui/TextLink";

export type BreadcrumbItem = {
  label: string;
  /** Where the crumb goes. Not needed for the last, which is the current page. */
  to?: string;
};

/**
 * Where this page sits in its section, and the way back up: `Classifieds ›
 * Guitar for sale › Edit`. The last item is the current page, so it's plain
 * text (marked `aria-current`) however `to` is set; every earlier one links.
 * A long label is cut short with an ellipsis rather than wrapping the trail.
 *
 * Start at the section's own page, not "Home": the site navigation is already
 * there. A section's root page needs no trail of its own.
 */
export function Breadcrumbs({
  items,
  className,
}: {
  items: BreadcrumbItem[];
  className?: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1;
          return (
            <li key={index} className="flex min-w-0 items-center gap-2">
              {isCurrent || !item.to ? (
                <BreadcrumbLabel current={isCurrent}>
                  {item.label}
                </BreadcrumbLabel>
              ) : (
                <TextLink to={item.to} className="truncate">
                  {item.label}
                </TextLink>
              )}
              {!isCurrent && <BreadcrumbSeparator />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function BreadcrumbLabel({
  current,
  children,
}: {
  current: boolean;
  children: ReactNode;
}) {
  return (
    <span
      aria-current={current ? "page" : undefined}
      className={clsx("truncate", current && "font-bold")}
    >
      {children}
    </span>
  );
}

function BreadcrumbSeparator() {
  return (
    <span aria-hidden className="text-gray-500">
      ›
    </span>
  );
}
