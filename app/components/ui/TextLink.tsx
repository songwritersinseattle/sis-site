import { Link, type LinkProps } from "react-router";
import clsx from "clsx";

export type TextLinkSize = "xs" | "sm";

export const textLinkSizeClasses: Record<TextLinkSize, string> = {
  xs: "text-xs",
  sm: "text-sm",
};

export type TextLinkProps = { size?: TextLinkSize } & Omit<
  LinkProps,
  "className"
> & { className?: string };

/**
 * The "underline hover:no-underline" text-link treatment for a real
 * react-router navigation (`to`). See TextAnchor for the same treatment on
 * a plain `<a href>` (external links, or an in-page `#fragment` jump —
 * deliberately a separate component rather than one component unioning
 * Link/anchor props, since that union-of-props pattern is easy to get
 * subtly wrong as either side's prop set evolves.
 *
 * See TextButton for the same visual treatment on a <button> styled to
 * look like a link rather than navigate (e.g. a table row's "Remove").
 */
export function TextLink({ size, className, ...props }: TextLinkProps) {
  const classes = clsx(
    "underline hover:no-underline",
    size && textLinkSizeClasses[size],
    className,
  );
  return <Link className={classes} {...props} />;
}
