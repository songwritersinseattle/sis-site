import { auth } from "~/lib/auth.server";
import { impersonatedByOf } from "~/lib/impersonation";
import { getImpersonationBanner } from "~/lib/impersonation.server";
import { getUserWithRoles } from "~/lib/auth-user.server";
import { buildAbility } from "~/lib/ability.server";
import { toCurrentUserResponseData } from "~/lib/current-user-response";
import { Route } from "./+types/current-user";

export async function loader({ request }: Route.LoaderArgs) {
  const session = await auth.api.getSession({ headers: request.headers });

  if (!session?.user) {
    return Response.json({ user: null });
  }

  const authUser = await getUserWithRoles(session.user.id);
  if (!authUser) {
    return Response.json({ user: null });
  }

  const adminId = impersonatedByOf(session.session);
  return Response.json({
    user: toCurrentUserResponseData(
      authUser,
      await buildAbility(authUser),
      adminId ? await getImpersonationBanner(adminId) : null,
    ),
  });
}
