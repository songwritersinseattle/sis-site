import clsx from "clsx";
import React from "react";

export type HeadingProps = React.ComponentProps<"h1"> & {
  level: 1 | 2 | 3 | 4 | 5 | 6;
};

export function Heading({ level, className, ...otherProps }: HeadingProps) {
  return React.createElement(`h${level}`, {
    ...otherProps,
    className: clsx(
      "font-serif font-bold",
      {
        "text-3xl": level === 1,
        "text-2xl": level === 2,
        "text-xl": level === 3,
        "text-lg": level === 4,
      },
      className,
    ),
  });
}

function headingComponent(
  level: HeadingProps["level"],
): React.FunctionComponent<Omit<HeadingProps, "level">> {
  return (props: Omit<HeadingProps, "level">) => (
    <Heading level={level} {...props} />
  );
}

export const Heading1 = headingComponent(1);
export const Heading2 = headingComponent(2);
export const Heading3 = headingComponent(3);
export const Heading4 = headingComponent(4);
export const Heading5 = headingComponent(5);
export const Heading6 = headingComponent(6);
