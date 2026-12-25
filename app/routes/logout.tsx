import { useEffect } from "react";
import { useNavigate } from "react-router";
import { authClient } from "~/lib/auth-client";
import { clearCachedCurrentUser } from "~/lib/client-user-api";

export default function Logout() {
  const navigate = useNavigate();

  useEffect(() => {
    authClient.signOut().then(() => {
      clearCachedCurrentUser();
      navigate("/", { replace: true });
    });
  }, [navigate]);

  return (
    <div className="text-center mt-20">
      <p>Logging out...</p>
    </div>
  );
}
