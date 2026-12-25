import { ballast } from "@ballast-js/app/vite";
import { reactRouter } from "@react-router/dev/vite";
import { sentryReactRouter } from "@sentry/react-router/vite";
import { defineConfig } from "vite";
import path from "path";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";

export default defineConfig(async (config) => ({
  plugins: [
    // Console piping (on by default) forwards server console output to the
    // browser console and browser console output back to the terminal. Each
    // direction logs through console.*, which the other direction then pipes
    // again, so a single server console.warn — e.g. Better Auth's "Base URL
    // is not set" — starts a feedback loop that nests every message inside the
    // last, pinning the CPU and filling the disk with log output.
    devtools({ consolePiping: { enabled: false } }),
    tailwindcss(),
    ballast(),
    reactRouter(),
    ...(await sentryReactRouter(
      {
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        authToken: process.env.SENTRY_AUTH_TOKEN,
      },
      config,
    )),
  ],
  build: {
    sourcemap: true,
  },
  ssr: {
    // Bundle every dependency into build/server/index.js instead of leaving
    // ~80 packages external. The server bundle is loaded cold by the prerender
    // step, whose first request has a hard 10s timeout that React Router
    // doesn't let us raise — resolving that many external packages (mostly
    // reading package.json files) took 8–11s on a CI runner and sometimes
    // blew it, failing the deploy. SST re-bundles this file for Lambda anyway.
    // Build-only: `yarn dev` and Vitest keep Vite's default externalization.
    noExternal: config.command === "build" ? true : undefined,
  },
  resolve: {
    alias: {
      "~": path.resolve(import.meta.dirname, "./app"),
    },
  },
}));
