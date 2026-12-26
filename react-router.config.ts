import path from "node:path";
import type { Config } from "@react-router/dev/config";

export default {
  ssr: true,
  splitRouteModules: "enforce",
  future: {
    unstable_optimizeDeps: true,
  },
  async buildEnd({ reactRouterConfig }) {
    // Only inject/upload/delete the client directory. Injecting the server
    // bundle here causes a duplicate _sentryDebugIds snippet when SST's
    // esbuild later re-bundles build/server/index.js — the duplicate overrides
    // the correct debug ID injected by the postbuild hook and breaks resolution.
    const clientDir = path.join(reactRouterConfig.buildDirectory, "client");
    const { uploadSourceMaps } =
      await import("@ballast-js/errors/sentry/sourcemaps");
    // Also deletes the client maps, so they aren't deployed to the CDN. The
    // web server's Lambda finalizes the release (see sst.config.ts).
    await uploadSourceMaps(clientDir, { createRelease: true });
  },
  // Nothing is prerendered: pages and posts are rows in the database (#623,
  // #624), so the server renders every route. That also keeps the static build
  // free of folders named like a route (a top-level `posts/` or `tag/` there
  // would send every path under it to the bucket instead of the server; see
  // POST_IMAGE_BASE_URL), and the build needs no database or content to run.
  serverModuleFormat: "esm",
} satisfies Config;
