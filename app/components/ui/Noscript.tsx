import { createContext, useContext, type ReactNode } from "react";

const InsideNoscript = createContext(false);

/**
 * Content for visitors without JavaScript.
 *
 * Use this instead of `<noscript>`. HTML has no nested `<noscript>`: the outer
 * one ends at the first `</noscript>`, so what follows is parsed as ordinary
 * markup and the page no longer matches what React rendered, which fails
 * hydration. Inside another `Noscript` this renders its children as they are,
 * since they are already only for visitors without JavaScript.
 */
export function Noscript({ children }: { children: ReactNode }) {
  const inside = useContext(InsideNoscript);
  if (inside) return <>{children}</>;
  return (
    <noscript>
      <InsideNoscript.Provider value>{children}</InsideNoscript.Provider>
    </noscript>
  );
}
