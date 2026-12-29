import type { RouterContextProvider } from "react-router";
import { getAbility } from "~/lib/ability.server";

/** Throws a 403 unless the viewer edits pages or posts, the two things that upload into the CMS libraries. */
export async function requireContentEditor(
  context: Readonly<RouterContextProvider>,
): Promise<void> {
  const ability = await getAbility(context);
  if (!ability.canAll("update", "Page") && !ability.canAll("update", "Post")) {
    throw new Response("Forbidden", { status: 403 });
  }
}
