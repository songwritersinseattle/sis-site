import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createMongoAbility } from "@casl/ability";
import { AbilityProvider, useAbility } from "@casl/react";
import {
  AppAbility,
  type AbilitySubject,
  type Action,
  type RawAbility,
} from "~/lib/abilities";
import { useCurrentUser } from "~/lib/client-user-api";

/**
 * Provides the signed-in user's ability to the component tree, rebuilt from
 * the rules the server sent with the current-user payload. Until that payload
 * is known (server render, first paint) the ability is empty, so anything
 * gated on it is hidden rather than shown and then taken away.
 */
export function AppAbilityProvider({ children }: { children: ReactNode }) {
  const currentUser = useCurrentUser();
  // One instance for the life of the app: `update` re-renders consumers
  // (useAbility, <CanAll>) without remounting the tree.
  const [raw] = useState(() => createMongoAbility<RawAbility>([]));
  const rules = currentUser?.abilityRules;

  useEffect(() => {
    raw.update(rules ?? []);
  }, [raw, rules]);

  return <AbilityProvider value={raw}>{children}</AbilityProvider>;
}

/**
 * The current user's ability. It is one object whose answers change in place,
 * so read what you need during render rather than keeping the object in a
 * memo's dependencies.
 */
export function useAppAbility(): AppAbility {
  const raw = useAbility<RawAbility>();
  return useMemo(() => new AppAbility(raw), [raw]);
}

/** Renders its children when the user may do this to every record of the type. */
export function CanAll({
  action,
  type,
  children,
}: {
  action: Action;
  type: AbilitySubject;
  children: ReactNode;
}) {
  return useAppAbility().canAll(action, type) ? <>{children}</> : null;
}

/** Renders its children when the user may do this to this particular record. */
export function CanOne({
  action,
  type,
  record,
  children,
}: {
  action: Action;
  type: AbilitySubject;
  record: object;
  children: ReactNode;
}) {
  return useAppAbility().canOne(action, type, record) ? <>{children}</> : null;
}
