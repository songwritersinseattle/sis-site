import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/**
 * Returns false during SSR and the hydration render, true on every client
 * render after. Use this to defer any rendering that must match the
 * browser's own environment (timezone, locale, `window`-dependent values)
 * rather than the SSR server's — rendering it during hydration would cause a
 * mismatch between server-rendered markup and the client's first render.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
