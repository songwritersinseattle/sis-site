/** `?show=` narrows the events views to a member's own; absent means all events. */
export const SHOW_PARAM = "show";

export const SHOW_OPTIONS = [
  { value: "", label: "All events" },
  { value: "mine", label: "My events" },
  { value: "mine-cancelled", label: "My events, including cancelled RSVPs" },
] as const;
