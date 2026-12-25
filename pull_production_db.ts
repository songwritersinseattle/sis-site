#!/usr/bin/env yarn run tsx

import * as dotenv from "dotenv";
import { execSync } from "child_process";

dotenv.config();

const PROD_DATABASE_URL = process.env.PROD_DATABASE_URL;
const DATABASE_URL = process.env.DATABASE_URL;

if (!PROD_DATABASE_URL) throw new Error("PROD_DATABASE_URL is not set");
if (!DATABASE_URL) throw new Error("DATABASE_URL is not set");

const localUrl = new URL(DATABASE_URL);
if (localUrl.hostname !== "localhost" && localUrl.hostname !== "127.0.0.1") {
  throw new Error(
    `This script only supports a local DATABASE_URL (host must be localhost), got host "${localUrl.hostname}"`,
  );
}
const localDbName = localUrl.pathname.slice(1);

const dumpFile = "songwriters_in_seattle_production.sql";
const skipDump = process.argv.includes("--skip-dump");

if (skipDump) {
  console.log("Skipping dump, using existing file...");
} else {
  console.log("Dumping production database...");
  execSync(
    `pg_dump --no-owner --no-privileges "${PROD_DATABASE_URL}" > ${dumpFile}`,
    { stdio: "inherit", shell: "/bin/bash" },
  );
}

console.log(`Dropping and recreating local database "${localDbName}"...`);
const maintenanceUrl = new URL(localUrl);
maintenanceUrl.pathname = "/postgres";
execSync(
  `psql "${maintenanceUrl}" -c 'DROP DATABASE IF EXISTS "${localDbName}"' -c 'CREATE DATABASE "${localDbName}"'`,
  { stdio: "inherit", shell: "/bin/bash" },
);

console.log("Restoring dump to local database...");
execSync(`psql "${localUrl}" < ${dumpFile}`, {
  stdio: "inherit",
  shell: "/bin/bash",
});

console.log("Done.");
