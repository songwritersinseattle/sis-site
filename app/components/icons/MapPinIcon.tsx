import type { ComponentProps } from "react";

/** A map marker, which @radix-ui/react-icons lacks — drawn to its 15x15 sizing convention, like FunnelIcon. */
export function MapPinIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path
        fillRule="evenodd"
        d="M7.5 1C4.74 1 2.5 3.18 2.5 5.88C2.5 9.25 7.5 14 7.5 14C7.5 14 12.5 9.25 12.5 5.88C12.5 3.18 10.26 1 7.5 1ZM7.5 7.75C6.4 7.75 5.5 6.85 5.5 5.75C5.5 4.65 6.4 3.75 7.5 3.75C8.6 3.75 9.5 4.65 9.5 5.75C9.5 6.85 8.6 7.75 7.5 7.75Z"
        fill="currentColor"
      />
    </svg>
  );
}
