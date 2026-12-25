import { getUserPhotoUrls } from "~/lib/userPhotos.server";
import { db, type DbOrTx } from "~/lib/db";
import {
  CAPABILITIES,
  type Capability,
  type CapabilityGrantScopeType,
} from "~/lib/db/schema";
import type { AppAbility } from "~/lib/abilities";
import { assertCanAll } from "~/lib/ability.server";
import {
  deleteGrant,
  findGrantCovering,
  insertGrant,
  listGrantsAtScope,
  type CapabilityGrantScope,
} from "~/lib/repositories/capabilityGrants.server";
import { findUserByEmail } from "~/lib/repositories/user.server";

/**
 * Parses the comma-separated `capability` form field CapabilityGrantsTable's
 * "addGrant" action submits (one value from a single checkbox toggle, or
 * several from the add-person form's checkbox group) into validated
 * Capability values — a 400 for anything outside CAPABILITIES rather than
 * silently inserting a bogus capability string into the grants table.
 */
export function parseCapabilities(
  raw: FormDataEntryValue | null,
): Capability[] {
  const values = typeof raw === "string" ? raw.split(",").filter(Boolean) : [];
  for (const value of values) {
    if (!(CAPABILITIES as readonly string[]).includes(value)) {
      throw new Response("Bad Request", { status: 400 });
    }
  }
  return values as Capability[];
}

export type CapabilityGrantRow = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  // Keyed by capability, present only for capabilities this person actually
  // holds at this scope — value is the grant row's id (what removeGrant
  // needs), absence means "not granted" (what an unchecked checkbox means).
  grants: Partial<Record<Capability, number>>;
};

/**
 * Every person holding at least one capability grant scoped to exactly
 * `scopeType`/`scopeId` (#183, #269) — not grants that happen to also cover
 * it via a broader category- or site-wide scope, which
 * eventAbility.server.ts's ability builders resolve separately. One row
 * per person, with every capability they hold at this scope, for a
 * spreadsheet-shaped admin table (person × capability) rather than a
 * separate list per capability.
 */
export async function getScopedCapabilityGrantsTable(
  scopeType: CapabilityGrantScopeType,
  scopeId: number,
  dbOrTx: DbOrTx = db,
): Promise<CapabilityGrantRow[]> {
  const grantRows = await listGrantsAtScope(dbOrTx, scopeType, scopeId);

  const photos = await getUserPhotoUrls(
    grantRows.map(({ user: grantee }) => grantee.id),
    dbOrTx,
  );

  const byUserId = new Map<string, CapabilityGrantRow>();
  for (const { id: grantId, capability, user: grantee } of grantRows) {
    let entry = byUserId.get(grantee.id);
    if (!entry) {
      entry = {
        userId: grantee.id,
        name: grantee.name,
        email: grantee.email,
        image: photos.get(grantee.id) ?? null,
        grants: {},
      };
      byUserId.set(grantee.id, entry);
    }
    entry.grants[capability] = grantId;
  }
  return [...byUserId.values()];
}

export async function addScopedCapabilityGrantByEmail(
  capability: Capability,
  scopeType: CapabilityGrantScopeType,
  scopeId: number,
  email: string,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  const targetUser = await findUserByEmail(dbOrTx, email);
  if (!targetUser) {
    return { error: `No account found with email ${email}` };
  }

  // Fail loud: the unique index on (userId, capability, scopeType, scopeId)
  // throws if this user already holds this exact grant, rather than
  // silently no-op'ing a duplicate add.
  await insertGrant(dbOrTx, {
    userId: targetUser.id,
    capability,
    scopeType,
    scopeId,
  });
  return { ok: true };
}

export async function addScopedCapabilityGrantByUserId(
  capability: Capability,
  scopeType: CapabilityGrantScopeType,
  scopeId: number,
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  // Fail loud on both the userId foreign key and the (userId, capability,
  // scopeType, scopeId) unique index rather than pre-checking either —
  // unlike addScopedCapabilityGrantByEmail there's no friendly "no such
  // account" branch to return here, since the only caller is the
  // user-search typeahead (CapabilityGrantsTable's AddPersonForm), which
  // only ever has a userId that existed at search time.
  await insertGrant(dbOrTx, {
    userId,
    capability,
    scopeType,
    scopeId,
  });
  return { ok: true };
}

/**
 * Grants `capability` to whichever of `userId`/`email` the caller has —
 * the add-person typeahead (CapabilityGrantsTable) submits a userId once
 * someone's been picked from search results, while GrantCheckbox (granting
 * an additional capability to a person already listed in the table) still
 * has only their email handy. Keeps the branching in one place rather than
 * repeated in every route's "addGrant" action case.
 */
export async function addScopedCapabilityGrant(
  capability: Capability,
  scopeType: CapabilityGrantScopeType,
  scopeId: number,
  target: { userId: string } | { email: string },
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true } | { error: string }> {
  if ("userId" in target) {
    return addScopedCapabilityGrantByUserId(
      capability,
      scopeType,
      scopeId,
      target.userId,
      dbOrTx,
    );
  }
  return addScopedCapabilityGrantByEmail(
    capability,
    scopeType,
    scopeId,
    target.email,
    dbOrTx,
  );
}

export async function removeCapabilityGrant(
  grantId: number,
  dbOrTx: DbOrTx = db,
): Promise<{ ok: true }> {
  await deleteGrant(dbOrTx, grantId);
  return { ok: true };
}

/**
 * Whether userId holds `capability` at global scope, or at any of the
 * category/series/event scopes named in `scope` — the check
 * the event and series abilities in
 * eventAbility.server.ts each used to hand-roll as "fetch every grant for
 * this user+capability, then `.some()` over the scope options that apply".
 */
export async function hasCapabilityGrant(
  userId: string,
  capability: Capability,
  scope: CapabilityGrantScope,
  dbOrTx: DbOrTx = db,
): Promise<boolean> {
  const grant = await findGrantCovering(dbOrTx, userId, capability, scope);
  return grant != null;
}

/**
 * Shared "addGrant" action-case body for events/manage/access.tsx and
 * admin/series/edit.tsx — admin-only, the same reasoning as
 * addSeriesHost/removeSeriesHost (#183): granting either capability at
 * event or series scope is at least as sensitive as being a host.
 */
export async function addGrantAction(
  scopeType: "event" | "series",
  scopeId: number,
  target: { userId: string } | { email: string },
  capabilities: Capability[],
  ability: AppAbility,
): Promise<{ ok: true } | { error: string }> {
  assertCanAll(ability, "manage", "EventSeries");
  const results = await Promise.all(
    capabilities.map((capability) =>
      addScopedCapabilityGrant(capability, scopeType, scopeId, target),
    ),
  );
  return results.find((r) => "error" in r) ?? { ok: true };
}

/** Shared "removeGrant" action-case body — see addGrantAction above. */
export async function removeGrantAction(
  grantId: number,
  ability: AppAbility,
): Promise<{ ok: true }> {
  assertCanAll(ability, "manage", "EventSeries");
  return removeCapabilityGrant(grantId);
}
