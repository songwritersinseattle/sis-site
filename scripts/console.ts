/**
 * Interactive REPL with a stage's SST secrets loaded into process.env, the
 * same way env.ts/db/index.ts/auth.server.tsx read them in a deployed
 * Lambda — so `await import("~/lib/db")`, `await import("~/lib/auth.server")`
 * etc. just work, connected to that stage. It asks you to type "production"
 * before opening one against production.
 *
 * This script doesn't call `sst shell` itself — that's the step that
 * actually materializes a stage's secrets (via SST_RESOURCES_JSON), and is
 * left as something you type explicitly each time rather than something a
 * script does on your behalf.
 *
 * Run with:
 *   yarn sst shell --stage production -- yarn tsx scripts/console.ts
 *   yarn sst shell --stage staging    -- yarn tsx scripts/console.ts
 *   yarn sst shell                    -- yarn tsx scripts/console.ts   # your personal stage
 */
import { openSstConsole } from "@ballast-js/config/sst-console";
import { manifest } from "../app/lib/envManifest";

process.exit(
  await openSstConsole(manifest, {
    hints: [
      "\nDropping into a tsx REPL. Try:",
      '  const { db } = await import("~/lib/db")',
      '  const { auth } = await import("~/lib/auth.server")\n',
    ],
  }),
);
