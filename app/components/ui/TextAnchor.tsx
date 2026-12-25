import type { ComponentProps } from "react";
import clsx from "clsx";
import {
  textLinkSizeClasses,
  type TextLinkSize,
} from "~/components/ui/TextLink";

export type TextAnchorProps = { size?: TextLinkSize } & Omit<
  ComponentProps<"a">,
  "className"
> & { className?: string };

/**
 * The same "underline hover:no-underline" treatment as TextLink, for a
 * plain `<a href>` — an external URL, or an in-page `#fragment` jump —
 * rather than a react-router navigation. See TextLink's doc comment for
 * why this is a separate component instead of one Link/anchor union.
 */
export function TextAnchor({
  size,
  className,
  children,
  ...props
}: TextAnchorProps) {
  const classes = clsx(
    "underline hover:no-underline",
    size && textLinkSizeClasses[size],
    className,
  );
  return (
    <a className={classes} {...props}>
      {children}
    </a>
  );
}
