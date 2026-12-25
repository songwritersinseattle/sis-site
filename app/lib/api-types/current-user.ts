import { z } from "zod";
import { createSelectSchema } from "drizzle-zod";
import { user } from "~/lib/db/authSchema";
import { ACTIONS, SUBJECTS } from "~/lib/abilities";

const RuleAction = z.enum(ACTIONS);
const RuleSubject = z.enum(SUBJECTS);

// The serialized form of a CASL rule (`ability.rules`). The client rebuilds
// its ability from these, so it needs the same rules the server decides with.
export const AbilityRulesSchema = z.array(
  z.object({
    action: z.union([RuleAction, z.array(RuleAction)]),
    subject: z.union([RuleSubject, z.array(RuleSubject)]),
    fields: z.union([z.string(), z.array(z.string())]).optional(),
    conditions: z.record(z.string(), z.unknown()).optional(),
    inverted: z.boolean().optional(),
    reason: z.string().optional(),
  }),
);

// The shape sent over the wire to the client — a subset of the full `user`
// row (see `AuthUser` in auth-context.ts) plus the user's roles. Deriving
// this from the same `user` table definition AuthUser is built from means
// the two can't independently drift on the fields they share.
export const CurrentUserResponseData = createSelectSchema(user)
  .pick({
    id: true,
    name: true,
    email: true,
    image: true,
    bio: true,
    accountSetupCompletedAt: true,
  })
  .extend({
    roles: z.array(z.string()),
    abilityRules: AbilityRulesSchema,
    // Set only while a superadmin is viewing the site as this user (#654):
    // the admin behind the session, for the banner.
    impersonatedBy: z.object({ id: z.string(), name: z.string() }).nullish(),
    // drizzle-zod's default date schema requires an actual Date instance,
    // but this field arrives on the client as the ISO string Response.json()
    // serialized it to — coerce it back rather than failing to parse.
    accountSetupCompletedAt: z.coerce.date().nullable(),
  });

export const CurrentUserResponse = z.union([z.null(), CurrentUserResponseData]);
