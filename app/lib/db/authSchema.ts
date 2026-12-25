import {
  boolean,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const ROLES = [
  "superadmin",
  "showcase_request_admin",
  "banner_admin",
] as const;
export type Role = (typeof ROLES)[number];

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  bio: text("bio"),
  // Created lazily on first waitlist card setup (#158) — not every user has
  // one.
  stripeCustomerId: text("stripe_customer_id"),
  // "Subscribe me to the mailing list" — synced to Listmonk for occasional
  // manual mass-email campaigns. Distinct from the "new event posted"
  // in-app notification preference (#65), which is a regular entry in
  // ~/lib/notifications' NOTIFICATION_TYPES rather than its own column.
  mailingListOptIn: boolean("mailing_list_opt_in").default(false).notNull(),
  // Who can view this member's public profile page (Milestone 6, #196) —
  // "public" (anyone, including signed-out visitors), "members" (any
  // authenticated member), or "invisible" (no one but the member
  // themselves and admins). Defaults to "members" rather than "public" so a
  // new member isn't opted into internet-wide visibility without choosing
  // it; surfaced both in account setup and in the profile settings form
  // (~/components/profile/ProfileForm).
  profileVisibility: text("profile_visibility")
    .$type<"public" | "members" | "invisible">()
    .notNull()
    .default("members"),
  // Null until the post-signup account setup flow (#237) is completed or
  // explicitly skipped. accountSetupMiddleware (app/lib/auth-middleware.ts)
  // redirects any signed-in user with a null value here to /account-setup on
  // every request — including existing users as of this column's rollout,
  // who go through the flow once too rather than being backfilled past it.
  accountSetupCompletedAt: timestamp("account_setup_completed_at", {
    mode: "date",
  }),
  // Fields required by better-auth's admin plugin (app/lib/auth.server.ts) —
  // `role` is unused by us (authorization runs entirely through userRoles
  // below); banned/banReason/banExpires back the admin bulk deactivate
  // feature and are enforced automatically on sign-in by the plugin's
  // session.create.before hook.
  role: text("role"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const userRoles = pgTable(
  "user_roles",
  {
    id: integer().primaryKey().generatedByDefaultAsIdentity(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.role)],
);

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  // The admin behind an impersonation session (#654), or null. Set by our own
  // `impersonation()` plugin; the admin plugin's stop endpoint reads it.
  impersonatedBy: text("impersonated_by"),
});

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    // Vestigial: better-auth 1.7.0–1.7.2 required this to scope account
    // identity (#253), but 1.7.3+ went back to (providerId, accountId) and no
    // longer writes it — see
    // https://better-auth.com/docs/guides/1-7-upgrade-guide. Kept nullable
    // (rather than dropped) so existing rows keep their backfilled values;
    // safe to drop in a later cleanup migration.
    issuer: text("issuer"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      mode: "date",
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      mode: "date",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  // better-auth identifies an account by these two and fails the sign-in when
  // it finds more than one row for them.
  (t) => [unique().on(t.providerId, t.accountId)],
);

// Backs @better-auth/passkey's `passkey` plugin (#253) — fields mirror
// node_modules/@better-auth/passkey/dist/index.mjs's schema definition.
export const passkey = pgTable("passkey", {
  id: text("id").primaryKey(),
  name: text("name"),
  publicKey: text("public_key").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  credentialID: text("credential_id").notNull(),
  counter: integer("counter").notNull(),
  deviceType: text("device_type").notNull(),
  backedUp: boolean("backed_up").notNull(),
  transports: text("transports"),
  createdAt: timestamp("created_at", { mode: "date" }),
  aaguid: text("aaguid"),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});
