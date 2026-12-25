import { createAuthContexts } from "@ballast-js/auth";
import { createContext } from "react-router";
import type { Session } from "better-auth";
import { InferSelectModel } from "drizzle-orm";
import { user } from "./db/authSchema";
import type { AppAbility } from "./abilities";
import type { Role } from "./db/authSchema";

export type AuthUser = InferSelectModel<typeof user> & { roles: Role[] };

// Neither has a default: reading one where authMiddleware didn't run throws
export const authContexts = createAuthContexts<AuthUser, Session>();
export const { userContext, sessionContext } = authContexts;

/** Filled lazily by getAbility() (~/lib/ability.server); never read it directly. */
export const abilityContext = createContext<Promise<AppAbility> | null>(null);
