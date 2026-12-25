/**
 * The admin behind an impersonation session (#654), or null for an ordinary
 * one. The column belongs to better-auth's admin plugin, which types it on
 * its own session type, so it is read here rather than assumed.
 */
export function impersonatedByOf(
  session: object | null | undefined,
): string | null {
  if (!session || !("impersonatedBy" in session)) return null;
  const { impersonatedBy } = session;
  return typeof impersonatedBy === "string" && impersonatedBy !== ""
    ? impersonatedBy
    : null;
}
