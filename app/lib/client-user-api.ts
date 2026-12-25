import { CurrentUserResponse } from "./api-types/current-user";
import { useEffect, useSyncExternalStore } from "react";
import type { z } from "zod";

type CurrentUser = z.infer<typeof CurrentUserResponse>;

const CACHED_CURRENT_USER_KEY = "sis-cached-current-user";

// Tiny external store backing useCurrentUser(). `undefined` means "not known
// yet"; `null` means "known to be logged out". Lazily seeded from the
// localStorage cache on first client read (never on the server), so the
// first paint can show the last-known state while the network request
// re-validates the session.
let currentUserState: CurrentUser | undefined;
let currentUserSeeded = false;
const currentUserListeners = new Set<() => void>();

function subscribeCurrentUser(listener: () => void) {
  currentUserListeners.add(listener);
  return () => {
    currentUserListeners.delete(listener);
  };
}

function getCurrentUserSnapshot() {
  if (!currentUserSeeded) {
    currentUserSeeded = true;
    currentUserState = readCachedCurrentUser();
  }
  return currentUserState;
}

function getCurrentUserServerSnapshot() {
  return undefined;
}

function readCachedCurrentUser(): CurrentUser | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  try {
    const raw = window.localStorage.getItem(CACHED_CURRENT_USER_KEY);
    if (!raw) {
      return undefined;
    }

    return CurrentUserResponse.parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

function writeCachedCurrentUser(user: CurrentUser) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (user) {
      window.localStorage.setItem(
        CACHED_CURRENT_USER_KEY,
        JSON.stringify(user),
      );
    } else {
      window.localStorage.removeItem(CACHED_CURRENT_USER_KEY);
    }
  } catch {
    // localStorage may be unavailable (private browsing, quota) - caching is best-effort
  }

  // Notify any already-mounted useCurrentUser() instances (e.g. the nav bar
  // surviving a client-side redirect after logout) that don't get to re-run
  // their fetch-on-mount effect.
  currentUserSeeded = true;
  currentUserState = user;
  currentUserListeners.forEach((listener) => listener());
}

// Call this after an explicit logout so the nav dropdown clears immediately
// instead of waiting for a future page load to notice the session is gone.
export function clearCachedCurrentUser() {
  writeCachedCurrentUser(null);
}

// Call this after an explicit login so the nav dropdown reflects the new
// session immediately — useCurrentUser() only fetches on mount, and a
// post-login client-side navigate() doesn't remount the nav bar, so without
// this it keeps showing "Log in" until a full page reload.
export async function refreshCachedCurrentUser() {
  const user = await fetchCurrentUser();
  writeCachedCurrentUser(user);
  return user;
}

export async function fetchCurrentUser() {
  // The endpoint is cheap and authoritative (one session lookup) — always
  // ask it rather than trying to guess client-side whether a session
  // exists. The localStorage cache below exists only to paint something
  // before this resolves, not to decide whether to call it.
  const response = await fetch("/api/current-user");
  const json = await response.json();
  const userResponse = CurrentUserResponse.parse(json.user);
  return userResponse;
}

export function useCurrentUser() {
  const currentUser = useSyncExternalStore(
    subscribeCurrentUser,
    getCurrentUserSnapshot,
    getCurrentUserServerSnapshot,
  );

  useEffect(() => {
    // Re-validate the session server-side; writing the result updates every
    // mounted useCurrentUser() instance through the store above.
    fetchCurrentUser()
      .then((user) => {
        writeCachedCurrentUser(user);
      })
      .catch((err) => {
        console.error("Error fetching current user:", err);
      });
  }, []);

  return currentUser;
}
