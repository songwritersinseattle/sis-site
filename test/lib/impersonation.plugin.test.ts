import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import {
  db,
  setupDb,
  teardownDb,
  resetDb,
  rollbackDb,
  stubDbTransactions,
} from "~/test/db";
import * as AuthSchema from "~/lib/db/authSchema";
import { impersonations } from "~/lib/db/schema";
import { impersonation } from "~/lib/impersonation.server";
import { impersonatedByOf } from "~/lib/impersonation";

// A real better-auth with the same two plugins the app mounts, over the test
// database: what matters is the session and cookie handling around them.
const testAuth = betterAuth({
  baseURL: "http://localhost:3000",
  secret: "a-test-secret-that-is-long-enough-1234567890",
  database: drizzleAdapter(db, { provider: "pg", schema: AuthSchema }),
  emailAndPassword: { enabled: true },
  plugins: [admin(), impersonation()],
});

beforeAll(async () => {
  await setupDb();
  stubDbTransactions();
});
afterAll(teardownDb);
beforeEach(resetDb);
afterEach(rollbackDb);

/** A browser's cookies: what the server sets replaces what it had. */
class Jar {
  #cookies = new Map<string, string>();

  absorb(headers: Headers) {
    for (const setCookie of headers.getSetCookie()) {
      const [pair, ...attributes] = setCookie.split(";").map((p) => p.trim());
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const expired = attributes.some((a) => /^max-age=0$/i.test(a));
      if (expired || value === "") this.#cookies.delete(name);
      else this.#cookies.set(name, value);
    }
  }

  get headers() {
    return new Headers({
      cookie: [...this.#cookies].map(([k, v]) => `${k}=${v}`).join("; "),
    });
  }

  has(partialName: string) {
    return [...this.#cookies.keys()].some((k) => k.includes(partialName));
  }
}

async function signUp(name: string, roles: string[] = []) {
  const jar = new Jar();
  const { headers, response } = await testAuth.api.signUpEmail({
    body: {
      name,
      email: `${name.toLowerCase()}@example.com`,
      password: "a-long-test-password",
    },
    returnHeaders: true,
  });
  jar.absorb(headers);
  if (roles.length > 0) {
    await db
      .insert(AuthSchema.userRoles)
      .values(roles.map((role) => ({ userId: response.user.id, role })));
  }
  return { jar, id: response.user.id };
}

async function start(jar: Jar, userId: string) {
  const { headers, response } = await testAuth.api.startImpersonation({
    headers: jar.headers,
    body: { userId },
    returnHeaders: true,
  });
  jar.absorb(headers);
  return response;
}

async function whoAmI(jar: Jar) {
  const session = await testAuth.api.getSession({ headers: jar.headers });
  return {
    userId: session?.user.id,
    impersonatedBy: impersonatedByOf(session?.session),
  };
}

describe("starting an impersonation", () => {
  it("makes the session the member's, remembers who is behind it, and audits it", async () => {
    const boss = await signUp("Boss", ["superadmin"]);
    const member = await signUp("Member");

    const before = Date.now();
    await start(boss.jar, member.id);

    expect(await whoAmI(boss.jar)).toEqual({
      userId: member.id,
      impersonatedBy: boss.id,
    });
    expect(boss.jar.has("admin_session")).toBe(true);

    const [row] = await db.select().from(impersonations);
    expect(row).toMatchObject({
      adminUserId: boss.id,
      targetUserId: member.id,
      endedAt: null,
    });
    // An hour, not the day an ordinary session lasts.
    const lasts = row.expiresAt.getTime() - before;
    expect(lasts).toBeGreaterThan(59 * 60 * 1000);
    expect(lasts).toBeLessThan(61 * 60 * 1000);
  });

  it("can be stopped, which puts the admin's own session back and closes the audit row", async () => {
    const boss = await signUp("Boss", ["superadmin"]);
    const member = await signUp("Member");
    await start(boss.jar, member.id);

    const { headers } = await testAuth.api.stopImpersonating({
      headers: boss.jar.headers,
      returnHeaders: true,
    });
    boss.jar.absorb(headers);

    expect(await whoAmI(boss.jar)).toEqual({
      userId: boss.id,
      impersonatedBy: null,
    });
    const [row] = await db.select().from(impersonations);
    expect(row.endedAt).toBeInstanceOf(Date);
  });

  it("closes the audit row when the member's session is signed out instead", async () => {
    const boss = await signUp("Boss", ["superadmin"]);
    const member = await signUp("Member");
    await start(boss.jar, member.id);

    await testAuth.api.signOut({ headers: boss.jar.headers });

    const [row] = await db.select().from(impersonations);
    expect(row.endedAt).toBeInstanceOf(Date);
  });

  it("leaves an ordinary sign-out alone", async () => {
    const member = await signUp("Member");
    await testAuth.api.signOut({ headers: member.jar.headers });
    expect(await db.select().from(impersonations)).toEqual([]);
  });

  it("starts a separate audit row each time", async () => {
    const boss = await signUp("Boss", ["superadmin"]);
    const one = await signUp("One");
    const two = await signUp("Two");

    await start(boss.jar, one.id);
    const stopped = await testAuth.api.stopImpersonating({
      headers: boss.jar.headers,
      returnHeaders: true,
    });
    boss.jar.absorb(stopped.headers);
    await start(boss.jar, two.id);

    const rows = await db.select().from(impersonations);
    expect(rows.map((r) => r.targetUserId).sort()).toEqual(
      [one.id, two.id].sort(),
    );
    expect(rows.filter((r) => r.endedAt === null)).toHaveLength(1);
  });
});

describe("refusing an impersonation", () => {
  async function expectRefused(jar: Jar, userId: string, status: number) {
    await expect(
      testAuth.api.startImpersonation({
        headers: jar.headers,
        body: { userId },
      }),
    ).rejects.toMatchObject({ statusCode: status });
    expect(await db.select().from(impersonations)).toEqual([]);
  }

  it.each([
    ["a member", []],
    ["a banner admin", ["banner_admin"]],
    ["a series admin", ["showcase_request_admin"]],
  ])("won't let %s", async (_who, roles) => {
    const someone = await signUp("Someone", roles);
    const target = await signUp("Target");
    await expectRefused(someone.jar, target.id, 403);
    expect(await whoAmI(someone.jar)).toMatchObject({ userId: someone.id });
  });

  it("won't let a superadmin view as themselves or as another superadmin", async () => {
    const boss = await signUp("Boss", ["superadmin"]);
    const other = await signUp("Other", ["superadmin"]);
    await expectRefused(boss.jar, boss.id, 403);
    await expectRefused(boss.jar, other.id, 403);
    expect(await whoAmI(boss.jar)).toMatchObject({ userId: boss.id });
  });

  it("says a user doesn't exist only to someone who could have used it", async () => {
    const boss = await signUp("Boss", ["superadmin"]);
    const member = await signUp("Member");
    await expectRefused(boss.jar, "nobody", 404);
    // Others learn nothing about which ids exist.
    await expectRefused(member.jar, "nobody", 403);
    expect(await whoAmI(member.jar)).toMatchObject({ userId: member.id });
  });

  it("won't start one without signing in", async () => {
    const target = await signUp("Target");
    await expect(
      testAuth.api.startImpersonation({
        headers: new Headers(),
        body: { userId: target.id },
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("won't start one from inside one", async () => {
    const boss = await signUp("Boss", ["superadmin"]);
    const one = await signUp("One");
    const two = await signUp("Two");
    await start(boss.jar, one.id);

    // Refused twice over: the session user is now the member, who has no
    // ability to impersonate, and the endpoint refuses an impersonated
    // session outright. Only the outcome is observable here.
    await expect(
      testAuth.api.startImpersonation({
        headers: boss.jar.headers,
        body: { userId: two.id },
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(
      await db
        .select()
        .from(impersonations)
        .where(eq(impersonations.targetUserId, two.id)),
    ).toEqual([]);
  });
});
