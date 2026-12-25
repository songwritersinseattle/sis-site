import { useState } from "react";

const UNSET = Symbol("useWhenChanged.unset");

/**
 * Calls `onChange` when `value` changes (compared with `Object.is`), and once
 * on the first render. Use it to mirror a changing input — a fetcher's
 * response, a route's `actionData` — into local state.
 *
 * It runs during render, using React's "adjust state when a prop changes"
 * pattern (https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes),
 * rather than in an effect: React re-renders immediately with the updated
 * state instead of painting a stale frame first and cascading a second
 * render. That means `onChange` must only set this component's own state;
 * side effects (network calls, navigation, a parent's callback) still belong
 * in an effect. `value` must keep its identity while unchanged, or this
 * renders forever.
 */
export function useWhenChanged<T>(value: T, onChange: (value: T) => void) {
  const [previous, setPrevious] = useState<T | typeof UNSET>(UNSET);
  if (!Object.is(previous, value)) {
    setPrevious(value);
    onChange(value);
  }
}
