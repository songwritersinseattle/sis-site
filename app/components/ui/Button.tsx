import clsx from "clsx";
import type { ComponentProps } from "react";
import { Link, type LinkProps } from "react-router";

const sizeClasses = {
  sm: "px-4 py-1.5 text-sm",
  md: "px-8 py-3",
  lg: "px-10 py-4 text-lg",
  // A square, evenly-padded size for an icon-only button (e.g. the message
  // thread's send button) — the other sizes assume a text label, so their
  // asymmetric px/py wouldn't center a small icon inside a circle.
  icon: "p-2.5",
};

// "gold" bundles its own padding/rounding (it's never combined with `size`)
// — it's the shared auth/account gold-submit-button look used across the
// login/signup/forgot-password/reset-password forms and my-account.
const variantClasses = {
  default: "bg-almost-black text-white rounded-full hover:bg-gray-700",
  gold: "bg-sis-gold border-sis-red border-2 px-4 py-2 rounded-2xl hover:bg-white",
  outline:
    "bg-transparent border-2 border-almost-black text-almost-black rounded-full hover:bg-almost-black hover:text-white",
};

type ButtonStyleProps = {
  size?: keyof typeof sizeClasses;
  variant?: keyof typeof variantClasses;
};

type ButtonProps = ComponentProps<"button"> & ButtonStyleProps;

// What makes a button look like one, shared by <Button> and <ButtonLink> so
// the two can't drift apart.
function buttonClasses({ size = "md", variant = "default" }: ButtonStyleProps) {
  return clsx(
    variantClasses[variant],
    (variant === "default" || variant === "outline") && sizeClasses[size],
  );
}

export function Button({ size, variant, ...props }: ButtonProps) {
  return (
    <button
      {...props}
      className={clsx(
        "hover:cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
        buttonClasses({ size, variant }),
        props.className,
      )}
    />
  );
}

type ButtonLinkProps = Omit<LinkProps, "className"> &
  ButtonStyleProps & { className?: string };

/**
 * A react-router link that looks like a <Button>: for an action that goes to
 * another page ("Post an ad", "Edit your ad"). Use <Button> for one that
 * submits or does something in place, and <TextLink> for a link that should
 * read as a link.
 */
export function ButtonLink({
  size,
  variant,
  className,
  ...props
}: ButtonLinkProps) {
  return (
    <Link
      {...props}
      className={clsx(
        "inline-block text-center",
        buttonClasses({ size, variant }),
        className,
      )}
    />
  );
}
