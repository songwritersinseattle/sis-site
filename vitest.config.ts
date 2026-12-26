import { defineConfig } from "vitest/config";
import { readdirSync, readFileSync } from "fs";
import path from "path";

// Loading the app's modules afresh for every test file is most of what the suite
// costs on CI, and only some files need it. A file that replaces a module gets
// its own copy of everything ("isolated"); the rest share one copy per worker
// ("shared"). Which is which is read from the file itself, so a new test lands
// in the right one by itself.
const needsIsolation = /\bvi\.(mock|doMock)\b/;
const testFiles = readdirSync(path.resolve(import.meta.dirname, "test"), {
  recursive: true,
  encoding: "utf8",
})
  .filter((file) => /\.(test|spec)\.tsx?$/.test(file))
  .map((file) => path.posix.join("test", file.split(path.sep).join("/")));
const isolatedFiles = testFiles.filter((file) =>
  needsIsolation.test(
    readFileSync(path.resolve(import.meta.dirname, file), "utf8"),
  ),
);

export default defineConfig({
  test: {
    environment: "node",
    // Undo vi.stubGlobal and vi.stubEnv before each test, so a file that stubs
    // can share its modules with other files.
    unstubGlobals: true,
    unstubEnvs: true,
    setupFiles: ["./vitest.setup.ts"],
    projects: [
      {
        extends: true,
        test: { name: "isolated", include: isolatedFiles },
      },
      {
        extends: true,
        test: {
          name: "shared",
          // Only the test directory, where every test lives: the default also
          // picks up copies of the suite in git worktrees under
          // .claude/worktrees.
          include: ["test/**/*.{test,spec}.{ts,tsx}"],
          exclude: ["**/node_modules/**", ...isolatedFiles],
          isolate: false,
        },
      },
    ],
    reporters: [
      "default",
      ["junit", { outputFile: "./test/reports/TEST-vitest.xml" }],
    ],
    coverage: {
      provider: "v8",
      include: ["app/**/*.{ts,tsx}"],
      exclude: ["app/routes/+types/**"],
    },
  },
  esbuild: {
    jsx: "automatic",
    jsxImportSource: "react",
  },
  resolve: {
    // More specific aliases must come before less specific ones.
    alias: [
      {
        find: /^~\/lib\/db$/,
        replacement: path.resolve(import.meta.dirname, "app/test/db"),
      },
      {
        find: /^~\/lib\/storage\.server$/,
        replacement: path.resolve(import.meta.dirname, "app/test/storage"),
      },
      {
        find: /^~\/lib\/env$/,
        replacement: path.resolve(import.meta.dirname, "app/test/env"),
      },
      {
        find: /^~\/lib\/mail\.server$/,
        replacement: path.resolve(import.meta.dirname, "app/test/mail"),
      },
      {
        find: /^~\/lib\/stripe\.server$/,
        replacement: path.resolve(import.meta.dirname, "app/test/stripe"),
      },
      {
        find: /^~\/lib\/auth\.server$/,
        replacement: path.resolve(import.meta.dirname, "app/test/auth"),
      },
      {
        find: /^~\/lib\/auth-client$/,
        replacement: path.resolve(import.meta.dirname, "app/test/authClient"),
      },
      { find: "~", replacement: path.resolve(import.meta.dirname, "app") },
    ],
  },
  plugins: [
    {
      // React Router generates +types/* files into .react-router/types/,
      // which TypeScript finds via rootDirs. Vite doesn't understand rootDirs,
      // so redirect any +types/* import to an empty shim (they're pure type
      // exports with no runtime content).
      name: "empty-types-shim",
      resolveId(id) {
        if (id.includes("+types/")) {
          return path.resolve(import.meta.dirname, "__mocks__/empty-module.ts");
        }
      },
    },
  ],
});
