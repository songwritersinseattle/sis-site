import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { ACCOUNT_SETUP_EXEMPT_PATHS } from "~/lib/account-setup-exempt-paths";
import {
  refreshCachedCurrentUser,
  useCurrentUser,
} from "~/lib/client-user-api";

// accountSetupMiddleware (~/lib/auth-middleware) only runs for
// server-rendered requests. Nothing is prerendered any more (see
// react-router.config.ts), so this client-side check is a second line of
// defence: once mounted it asks /api/current-user whether setup is
// unfinished. #631 left it in place; it may be redundant now.
export function AccountSetupRedirect() {
  const currentUser = useCurrentUser();
  const location = useLocation();
  const navigate = useNavigate();
  // The effect depends on this rather than on currentUser, which is a new
  // object after every check below.
  const seemsToNeedSetup =
    !!currentUser && !currentUser.accountSetupCompletedAt;

  useEffect(() => {
    if (!seemsToNeedSetup) return;
    if (ACCOUNT_SETUP_EXEMPT_PATHS.includes(location.pathname)) return;

    // What the browser last heard can be out of date, most obviously right
    // after finishing or skipping setup, so ask again before sending anyone
    // back there.
    let cancelled = false;
    refreshCachedCurrentUser()
      .then((user) => {
        if (!cancelled && user && !user.accountSetupCompletedAt) {
          navigate("/account-setup");
        }
      })
      .catch((error) => {
        console.error("Error checking account setup:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [seemsToNeedSetup, location.pathname, navigate]);

  return null;
}
