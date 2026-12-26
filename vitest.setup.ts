import { afterEach, beforeEach, vi } from "vitest";
import { auth } from "~/test/auth";
import { resetAuthClient } from "~/test/authClient";
import { resetEnv } from "~/test/env";
import { queue } from "~/test/jobs";
import { resetMail } from "~/test/mail";
import { resetStorage } from "~/test/storage";
import { resetStripe } from "~/test/stripe";

// ~/lib/env is aliased to ~/test/env in vitest.config.ts, so every test gets
// safe dummy values instead of the real env.ts parsing process.env (which
// would crash in CI and only "work" locally by silently reading a
// developer's .env file). Reset before each test so a test file's own
// per-test overrides (e.g. `env.TURNSTILE_SITE_KEY = "..."`) never leak into
// the next test.
beforeEach(resetEnv);
// The uploads bucket (~/lib/storage.server is aliased to ~/test/storage) starts empty
// for every test too.
beforeEach(resetStorage);
// Mail goes to memory (~/lib/mail.server is aliased to ~/test/mail) and Stripe
// is a double (~/lib/stripe.server is aliased to ~/test/stripe).
beforeEach(resetMail);
beforeEach(resetStripe);
// Better Auth is a fake, signed out (~/lib/auth.server is aliased to ~/test/auth),
// and queued jobs are recorded.
beforeEach(() => auth.reset());
beforeEach(queue.reset);
// The browser's auth client is a double (~/test/authClient).
beforeEach(resetAuthClient);

// Sentry isn't initialised under test, so every call is a no-op anyway, but
// importing the SDK to find that out cost about 150ms in each of the files
// that reach it. A test that wants to assert on a report mocks it itself.
vi.mock("@sentry/react-router", () => ({
  captureException: vi.fn<() => void>(),
  captureMessage: vi.fn<() => void>(),
  flush: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
  init: vi.fn<() => void>(),
}));

// Everything below is for tests that render into a DOM (the ones that opt into
// happy-dom with an `@vitest-environment` comment). Loading it for every file
// cost about 60ms of import time each, in the 150 or so files that never touch
// a DOM, which is a tenth of the suite's import time.
if (typeof window !== "undefined") {
  await import("@testing-library/jest-dom/vitest");
  const { cleanup } = await import("@testing-library/react");
  // RTL auto-cleanup requires globally-available afterEach (Vitest globals
  // option). Register it explicitly here so every DOM test gets cleanup.
  afterEach(cleanup);

  // Polyfill window.matchMedia for Radix UI components (not available in
  // happy-dom by default)
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi
      .fn<typeof window.matchMedia>()
      .mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn<MediaQueryList["addListener"]>(),
        removeListener: vi.fn<MediaQueryList["removeListener"]>(),
        addEventListener: vi.fn<MediaQueryList["addEventListener"]>(),
        removeEventListener: vi.fn<MediaQueryList["removeEventListener"]>(),
        dispatchEvent: vi.fn<MediaQueryList["dispatchEvent"]>(),
      })),
  });
}
