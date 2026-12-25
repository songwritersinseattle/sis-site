import type { ComponentProps } from "react";
import clsx from "clsx";
import {
  textLinkSizeClasses,
  type TextLinkSize,
} from "~/components/ui/TextLink";

export type TextButtonProps = {
  size?: TextLinkSize;
} & Omit<ComponentProps<"button">, "className"> & { className?: string };

/**
 * The same "underline hover:no-underline" treatment as TextLink, for an
 * in-page action (Remove, View, Cancel, a toggle) styled to look like a
 * link rather than navigate. Defaults to type="button" so it never
 * accidentally submits an enclosing form, same as every hand-rolled
 * instance of this pattern already did.
 */
export function TextButton({
  size,
  className,
  type = "button",
  ...props
}: TextButtonProps) {
  const classes = clsx(
    "underline hover:no-underline",
    size && textLinkSizeClasses[size],
    className,
  );
  return <button type={type} className={classes} {...props} />;
}
