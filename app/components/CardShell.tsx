import { Link } from "react-router";
import clsx from "clsx";
import type { ReactNode } from "react";

// A WordPress-migration asset (a different crop than Layout.server.tsx's
// email logo, which points at its own production URL) — served as a static
// public/ file rather than an app/images import.
const PLACEHOLDER_LOGO_SRC = "/brand/logo-square.png";

/**
 * The image slot of a card — the real photo when there is one, otherwise a
 * dimmed SiS logo mark on a flat grey field (#264) — so a card without an
 * image doesn't leave its text starting at a different indent than one that
 * has an image. Shared by the event cards and the classified ad cards.
 */
function CardImage({
  imageUrl,
  className,
}: {
  imageUrl?: string | null;
  className: string;
}) {
  if (imageUrl) {
    return (
      <img src={imageUrl} alt="" className={clsx(className, "object-cover")} />
    );
  }

  return (
    <div
      className={clsx(
        className,
        "bg-gray-200 flex items-center justify-center",
      )}
    >
      <img
        src={PLACEHOLDER_LOGO_SRC}
        alt=""
        className="w-1/3 max-w-16 opacity-20 grayscale"
      />
    </div>
  );
}

type CardShellProps = {
  /** Renders as a link to this URL; omit for a non-interactive card. */
  href?: string;
  /**
   * Extra details (e.g. an attendee count) in the list layout: a
   * right-aligned column, or under the text in a narrow card. Passing it (even as `null`, for an empty column) also selects
   * the list layout when `layout` isn't given.
   */
  aside?: ReactNode;
  /** A button for the card's lower right, in the list layout. */
  action?: ReactNode;
  /**
   * "list" puts the image in a column flush to the card's left edge, as tall
   * as the card, beside the text, which keeps a long list scannable. "grid"
   * puts it as a full-width banner above the text, for the home page's card
   * grids. Defaults to "list" if there's an `aside`, otherwise "grid".
   */
  layout?: "list" | "grid";
  /**
   * The card's image — or `null`/`undefined` for a placeholder in the same
   * slot, so cards without one still line up with cards that have one (#264).
   */
  imageUrl?: string | null;
  children: ReactNode;
};

/**
 * The shared image-and-text card: border, the image slot, padded text, and
 * the optional link and sidebar. Used by the event cards and the classified
 * ads listing. Deliberately not used by `SeriesInfoBox`, which has a
 * different shape.
 *
 * Padding lives on an inner wrapper around the text content rather than on
 * the outer bordered box, so the image can bleed flush to the card's own
 * edges instead of floating inset within the padding.
 */
export function CardShell({
  href,
  aside,
  action,
  layout = aside !== undefined ? "list" : "grid",
  imageUrl,
  children,
}: CardShellProps) {
  const content =
    layout === "list" ? (
      <div data-card-row className="flex items-stretch">
        <CardImage
          imageUrl={imageUrl}
          className="w-20 sm:w-24 shrink-0 self-stretch"
        />
        {/* A container, so the extras sit beside the text or under it
            depending on the card's own width — a phone and a popover are both
            narrow. */}
        <div data-card-body className="@container min-w-0 grow p-4">
          <div className="flex h-full flex-col gap-2 @sm:flex-row @sm:justify-between @sm:gap-4">
            <div className="min-w-0 grow">{children}</div>
            {(aside || action) && (
              <div className="flex shrink-0 items-end justify-between gap-3 @sm:flex-col">
                <div className="text-sm text-gray-600 empty:hidden @sm:text-right">
                  {aside}
                </div>
                <div className="ml-auto empty:hidden @sm:mt-auto">{action}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    ) : (
      <>
        <CardImage imageUrl={imageUrl} className="w-full h-32 sm:h-40" />
        <div className="p-4">{children}</div>
      </>
    );

  const className = clsx("border-2 border-black overflow-hidden", {
    "block hover:bg-gray-50 transition-colors": href,
  });

  if (href) {
    return (
      <Link to={href} className={className}>
        {content}
      </Link>
    );
  }

  return <div className={className}>{content}</div>;
}
