import clsx from "clsx";
import type { ComponentProps } from "react";

type BoxProps = ComponentProps<"div"> & {
  variant?: "default" | "secondary" | "danger" | "warning";
  /**
   * Full-bleed banner image above the box's padded content, flush to the
   * box's own border — like CardShell's card image, but with no
   * placeholder when absent, since not every Box is event-shaped.
   */
  imageUrl?: string | null;
};

export function Box({ variant = "default", imageUrl, ...props }: BoxProps) {
  const borderClasses = {
    "border-2 bg-white border-black": variant === "default",
    "border-2 bg-white border-red-600": variant === "danger",
    "border-2 bg-yellow-50 border-yellow-500": variant === "warning",
    "border border-gray-400 bg-gray-100": variant === "secondary",
  };

  if (!imageUrl) {
    return (
      <div {...props} className={clsx("p-4", borderClasses, props.className)} />
    );
  }

  const { children, className, ...rest } = props;
  return (
    <div
      {...rest}
      className={clsx("overflow-hidden", borderClasses, className)}
    >
      <img src={imageUrl} alt="" className="w-full h-48 sm:h-64 object-cover" />
      <div className="p-4">{children}</div>
    </div>
  );
}
