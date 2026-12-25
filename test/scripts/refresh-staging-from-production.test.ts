import { describe, it, expect } from "vitest";
import {
  describeUrl,
  planRefresh,
} from "../../scripts/refresh-staging-from-production";

const PROD = "postgres://prod_user:prod-secret@prod.example.com:5432/sis_site";
const STAGING =
  "postgres://stg_user:stg-secret@staging.example.com:5432/sis_site_staging";

const base = { productionUrl: PROD, stagingUrl: STAGING, apply: false };

describe("describeUrl", () => {
  it("shows host and database but never the credentials", () => {
    expect(describeUrl(PROD)).toBe("prod.example.com:5432/sis_site");
    expect(describeUrl(PROD)).not.toContain("secret");
  });
});

describe("planRefresh safety checks", () => {
  it("requires both URLs", () => {
    expect(() => planRefresh({ ...base, productionUrl: undefined })).toThrow(
      "PROD_DATABASE_URL is not set",
    );
    expect(() => planRefresh({ ...base, stagingUrl: undefined })).toThrow(
      "STAGING_DATABASE_URL is not set",
    );
  });

  it("refuses when staging and production are the same database", () => {
    expect(() => planRefresh({ ...base, stagingUrl: PROD })).toThrow(
      /same database/,
    );
  });

  it("refuses a target whose database name looks like production", () => {
    expect(() =>
      planRefresh({
        ...base,
        stagingUrl: "postgres://u:p@staging.example.com/sis_site_production",
      }),
    ).toThrow(/looks like production/);
  });

  it("refuses a local target unless explicitly allowed", () => {
    const local = "postgres://localhost/sis_scratch";
    expect(() => planRefresh({ ...base, stagingUrl: local })).toThrow(
      /local database/,
    );
    expect(
      planRefresh({ ...base, stagingUrl: local, allowLocalTarget: true })
        .target,
    ).toBe("localhost/sis_scratch");
  });

  it("requires --confirm to match the target when applying", () => {
    expect(() => planRefresh({ ...base, apply: true })).toThrow(
      "Pass --confirm=staging.example.com:5432/sis_site_staging",
    );
    expect(() =>
      planRefresh({ ...base, apply: true, confirm: "something-else" }),
    ).toThrow(/--confirm=/);
    expect(
      planRefresh({
        ...base,
        apply: true,
        confirm: "staging.example.com:5432/sis_site_staging",
      }).target,
    ).toBe("staging.example.com:5432/sis_site_staging");
  });

  it("never puts a credential in the plan", () => {
    const plan = planRefresh(base);
    expect(JSON.stringify(plan)).not.toMatch(/secret/);
  });
});

describe("planRefresh contents", () => {
  it("skips secrets, donations and messages by default", () => {
    const { excludedTableData } = planRefresh(base);
    expect(excludedTableData).toEqual(
      expect.arrayContaining([
        "session",
        "verification",
        "passkey",
        "calendar_feed_tokens",
        "donations",
        "messages",
        "conversations",
      ]),
    );
  });

  it("copies messages and donations when asked", () => {
    const { excludedTableData } = planRefresh({
      ...base,
      keepMessages: true,
      keepDonations: true,
    });
    expect(excludedTableData).not.toContain("messages");
    expect(excludedTableData).not.toContain("donations");
    expect(excludedTableData).toContain("session");
  });

  it("clears OAuth tokens, passwords and Stripe ids by default", () => {
    const sql = planRefresh(base).scrubSql.join("\n");
    expect(sql).toContain("access_token = null");
    expect(sql).toContain("set password = null");
    expect(sql).toContain("stripe_customer_id = null");
    expect(sql).toContain("registrations set stripe_payment_method_id = null");
  });

  it("can keep passwords for named logins, quoting their emails", () => {
    const sql = planRefresh({
      ...base,
      keepPasswordFor: ["Me@Example.com", "o'brien@example.com"],
    }).scrubSql.join("\n");
    expect(sql).toContain("'me@example.com'");
    expect(sql).toContain("'o''brien@example.com'");
    expect(sql).toContain("not in (select id from");
  });

  it("can keep every password", () => {
    const sql = planRefresh({ ...base, keepPasswords: true }).scrubSql.join(
      "\n",
    );
    expect(sql).not.toContain("password = null");
    expect(sql).toContain("access_token = null");
  });

  it("wipes the public and drizzle schemas rather than dropping the database", () => {
    const { wipeSql } = planRefresh(base);
    expect(wipeSql).toEqual([
      "drop schema if exists public cascade",
      "drop schema if exists drizzle cascade",
      "create schema public",
    ]);
  });
});
