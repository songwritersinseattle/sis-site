import { useState } from "react";
import { Box } from "~/components/ui/Box";
import { Button } from "~/components/ui/Button";
import { CanOne } from "~/components/auth/AppAbility";
import { refreshCachedCurrentUser } from "~/lib/client-user-api";

/**
 * "View as this member" (#654). Whether it shows is the ability's call: not
 * for yourself, and not for another superadmin.
 */
export function ImpersonateUserBox({
  user,
}: {
  user: { id: string; name: string; roles: string[] };
}) {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setStarting(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/impersonation/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message ?? `HTTP ${response.status}`);
      }
      // A full load, so every loader runs as the member.
      await refreshCachedCurrentUser();
      window.location.assign("/");
    } catch (e) {
      setStarting(false);
      setError(e instanceof Error ? e.message : "Couldn't start.");
    }
  }

  return (
    <CanOne
      action="create"
      type="Impersonation"
      record={{ targetUserId: user.id, targetRoles: user.roles }}
    >
      <Box>
        <h3 className="font-bold text-lg mb-2">View as this member</h3>
        <p className="mb-4 text-sm text-gray-700">
          See the site as {user.name} sees it, for an hour. It's read-only:
          nothing can be sent, bought or changed as them, and it's recorded that
          you did this.
        </p>
        <Button type="button" onClick={start} disabled={starting}>
          {starting ? "Starting…" : `View as ${user.name}`}
        </Button>
        {error && <p className="text-red-700 text-sm mt-2">{error}</p>}
      </Box>
    </CanOne>
  );
}
