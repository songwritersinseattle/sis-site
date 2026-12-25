import type { ComponentProps } from "react";

/** No funnel/filter shape ships in @radix-ui/react-icons — hand-drawn to match its 15x15 sizing convention (see DataTable.tsx's sort icons). */
export function FunnelIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d="M2 2H13L9 7.5V12L7.5 13.5L6 12V7.5L2 2Z" fill="currentColor" />
    </svg>
  );
}
