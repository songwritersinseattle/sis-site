import { useSyncExternalStore, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

function subscribeNever() {
  return () => {};
}

export default function ClientOnly({ children, fallback = null }: Props) {
  const mounted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  return mounted ? <>{children}</> : <>{fallback}</>;
}
