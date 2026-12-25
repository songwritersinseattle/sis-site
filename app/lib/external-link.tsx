import { ExternalLinkIcon } from "@radix-ui/react-icons";
import type { ReactNode } from "react";

export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

export function externalLinkProps(
  href: string,
): { target: "_blank"; rel: "noopener noreferrer" } | Record<string, never> {
  return isExternalHref(href)
    ? { target: "_blank", rel: "noopener noreferrer" }
    : {};
}

// Appends the "opens in a new tab" indicator icon when `href` is external.
// Used as a Link's children, not as the link element itself, so it composes
// safely with Radix's `asChild` slot pattern on the actual <Link>.
export function LinkLabel({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <>
      {children}
      {isExternalHref(href) && (
        <ExternalLinkIcon
          className="inline-block ml-1 align-text-top"
          aria-hidden
        />
      )}
    </>
  );
}
