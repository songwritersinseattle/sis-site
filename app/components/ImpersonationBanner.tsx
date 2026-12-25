import { useState } from "react";
import {
  refreshCachedCurrentUser,
  useCurrentUser,
} from "~/lib/client-user-api";

/**
 * Shown on every page while a superadmin is viewing the site as a member
 * (#654), so it is never possible to forget it isn't their own session.
 */
export function ImpersonationBanner() {
  const currentUser = useCurrentUser();
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);

  const admin = currentUser?.impersonatedBy;
  if (!currentUser || !admin) return null;

  async function stop() {
    setStopping(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/admin/stop-impersonating", {
        method: "POST",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // Back to the member's page in the admin, as the admin again.
      const target = currentUser!.id;
      await refreshCachedCurrentUser();
      window.location.assign(`/admin/users/${target}`);
    } catch {
      setStopping(false);
      setError("Couldn't stop. Try signing out instead.");
    }
  }

  return (
    <output className="block bg-yellow-300 text-almost-black border-b-2 border-yellow-600 px-5 py-2 text-center text-sm">
      You are <strong>{admin.name}</strong>, viewing the site as{" "}
      <strong>{currentUser.name}</strong>. It's read-only.{" "}
      <button
        type="button"
        onClick={stop}
        disabled={stopping}
        className="underline font-bold cursor-pointer disabled:opacity-50"
      >
        {stopping ? "Stopping…" : "Stop viewing as them"}
      </button>
      {error && <span className="text-red-700 ml-2">{error}</span>}
    </output>
  );
}
