import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { sweepResourceName } from "@ballast-js/jobs/sweeps";
import { SWEEPS } from "~/handlers/sweeps";

const handlersDir = path.resolve(__dirname, "../../app/handlers");
const read = (file: string) =>
  fs.readFileSync(path.join(handlersDir, file), "utf8");

describe("the sweep registry (app/handlers/sweeps.ts)", () => {
  it("has a handler file for every registered sweep, built with defineSweep under its own name", () => {
    const problems: string[] = [];
    for (const name of Object.keys(SWEEPS)) {
      const file = `${name}.ts`;
      if (!fs.existsSync(path.join(handlersDir, file))) {
        problems.push(`${file} doesn't exist`);
        continue;
      }
      const source = read(file);
      if (!/export const handler = defineSweep\(/.test(source)) {
        problems.push(`${file} doesn't export handler = defineSweep(...)`);
      }
      if (!source.includes(`defineSweep("${name}"`)) {
        problems.push(`${file} doesn't pass its own name to defineSweep`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("registers every handler built with defineSweep", () => {
    const sweepFiles = fs
      .readdirSync(handlersDir)
      .filter((file) => file.endsWith(".ts") && file !== "defineSweep.ts")
      .filter((file) => read(file).includes("defineSweep("))
      .map((file) => file.replace(/\.ts$/, ""))
      .sort();

    expect(sweepFiles).toEqual(Object.keys(SWEEPS).sort());
  });

  it("imports nothing but types, since ballast.config.ts is loaded at deploy time without the app's environment", () => {
    const source = fs.readFileSync(path.join(handlersDir, "sweeps.ts"), "utf8");
    expect(source).not.toMatch(/^\s*import\s+(?!type\b)/m);
    expect(source).not.toMatch(/\brequire\(|\bimport\(/);
  });
});

describe("the sweeps' resource names", () => {
  // sweepsInfra (sst.config.ts) names each cron and Lambda this way.
  it("keeps the deployed Lambdas' names, so deploying doesn't replace them", () => {
    expect(Object.keys(SWEEPS).map(sweepResourceName).sort()).toEqual([
      "ExpireCheckoutHolds",
      "ExpireClassifiedAds",
      "PruneWorkClaims",
      "PurgeUnattachedBlobs",
    ]);
  });
});
