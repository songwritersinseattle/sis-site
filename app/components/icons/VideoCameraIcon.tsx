import type { ComponentProps } from "react";

/** A video camera (radix's VideoIcon is a play button) — drawn to its 15x15 sizing convention, like FunnelIcon. */
export function VideoCameraIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <rect x="1" y="3.5" width="9" height="8" rx="1.5" fill="currentColor" />
      <path d="M10.75 6.25L14 4V11L10.75 8.75V6.25Z" fill="currentColor" />
    </svg>
  );
}
