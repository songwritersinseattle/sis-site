# Testing

Run the test suite with:

```sh
yarn test
```

The project uses **Vitest** with two test styles.

## Isolated and shared test files

`vitest.config.ts` splits the files into two projects. A file that uses `vi.mock` or `vi.doMock` is **isolated**: it loads every module afresh. All other files are **shared**: each worker loads a module once and reuses it for file after file, which is much faster. The split is made from the file's contents, so there is nothing to register.

`vi.stubGlobal` and `vi.stubEnv` are undone before each test, and happy-dom files can be shared. So a shared file must not leave anything behind, or count on a fresh module: restore spies, timers and `process.env` changes, and don't expect a module-level counter (such as `insertTestUser`'s numbering) to start from zero. A failure that depends on file order shows up with `yarn test --sequence.shuffle.files`.

## Real-database tests (`setupDb()`/`app/test/db.ts`)

Many test files (anything calling `setupDb()`/`app/test/db.ts` in `beforeAll`, rather than mocking `~/lib/db` outright) run against a **real Postgres server** — `TEST_DATABASE_URL` must point at one (any local Postgres install works; this repo doesn't provision one). Create the database once (`createdb songwriters_in_seattle_test`) and set `TEST_DATABASE_URL=postgres://localhost/songwriters_in_seattle_test` in `.env` — CI's `postgres` service container uses the same database name.

Every test file inserts its own fixture rows, and quite a few reuse the same hardcoded literal values (e.g. an `eventCategories` row with `slug: "open-mic"`) — safe under the old per-file in-memory SQLite db (total isolation), but a real hazard once many test files share one live server: two files racing to insert the same not-yet-committed unique value can deadlock, not just fail. `setupDb()` avoids this by giving **each Vitest worker process its own Postgres database** (`<TEST_DATABASE_URL's database>_worker_<VITEST_POOL_ID>`, created and migrated on that worker's first test file, reused for every file after) rather than sharing one database server-wide — separate databases can never collide on the same unique value regardless of what fixtures each file inserts, so test files keep running fully in parallel. A `search_path`-scoped Postgres _schema_ per worker would be cheaper than a whole database, but doesn't work here: drizzle-kit's generated migration SQL hardcodes `"public".<table>` on every foreign key reference regardless of `search_path`, since `pgTable()` always assumes the public schema.

Within a worker, each test file's `setupDb()` opens a transaction (`BEGIN`) on a dedicated connection and never commits it; `resetDb()`/`rollbackDb()` use `SAVEPOINT`s inside that transaction for per-test isolation, and `teardownDb()` rolls the whole thing back in `afterAll`.

## Unit tests for loaders and actions (`.test.ts`)

Test `loader` and `action` functions in isolation by mocking their dependencies. Key patterns:

- Don't mock what works as it is. A mock makes the file isolated (above), so reach for one only to replace something that would hit the network or that the test asserts on.
  - `react-router` loads fine in Node: use the real `redirect` (it returns a `Response`) and context objects.
  - `~/lib/db`, `~/lib/env`, `~/lib/storage.server`, `~/lib/mail.server`, `~/lib/stripe.server`, `~/lib/auth.server` and `~/lib/auth-client` are already aliased to test doubles in `vitest.config.ts` (see below).
  - Importing a component doesn't require stubbing it.
- Put the real `userContext` / `manageEventContext` objects in the args' `context` as keys (e.g. `new Map([[userContext, user]])`).
- Cast args to `any` via a `makeArgs()` helper to avoid supplying unused route fields
- **Set `readDbContext` in the args' `context`.** Loaders and actions read their database from `context.get(readDbContext)` (`~/lib/db-context`), not by importing `db`. `readDbContext` is built with `createContext(db)`, but a plain `Map` (or `{ get }`) used as a test context ignores that default, so the loader gets `undefined` and fails with `Cannot read properties of undefined (reading 'query')`, which doesn't point at the cause. Add the test `db` yourself, e.g. `context.set(readDbContext, db)` with `db` from `~/test/db`.

## Email and Stripe

Don't mock the email or Stripe modules. Both have a shared double, reset before each test.

**Email** (`app/test/mail.ts`): the app's real email code runs, and `@ballast-js/mail`'s `testAdapter()` keeps each message instead of sending it. Assert on what was sent, not on which `send…` function was called:

```ts
import { sentAbout, sentMail, sentSubjects, textOf } from "~/test/mail";

expect(sentSubjects()).toEqual(["ada@example.com: RSVP confirmed: Open Mic"]);
expect(sentAbout("New RSVP: ", "host@example.com")).toHaveLength(1);
expect(textOf(sentMail[0])).toContain("reason: Spam"); // body, unwrapped
expect(sentMail).toEqual([]); // nothing sent
```

A job takes `mailTransport` from the same module in its context. To make a send fail, spy on it and restore the spy:

```ts
const send = vi
  .spyOn(mailTransport, "sendMail")
  .mockRejectedValueOnce(new Error("SES down"));
// ...
send.mockRestore();
```

**Stripe** (`app/test/stripe.ts`): `getStripeClient()` returns `stripeClient`. A call that no test has set up throws. Set results in `beforeEach` or in the test, since the reset undoes anything set earlier:

```ts
import { stripeClient } from "~/test/stripe";

stripeClient.refunds.create.mockResolvedValue({ id: "re_test_1" });
```

Add a method to the double when the app starts calling a new one.

## Jobs, stored files and uploads

Don't mock a job module or the function that enqueues it. Every queued job is recorded on `queue` (`app/test/jobs.ts`, from `@ballast-js/jobs/testing`'s `testQueue()`), which is emptied before each test:

```ts
import { queue } from "~/test/jobs";

await action(args);
expect(queue.queued).toEqual([
  { jobName: "announceEvent", payload: { eventId } },
]);
```

`queue.failNext(error)` makes the next enqueue fail. To run a job instead, use `runJobInline()` (`app/test/runJobInline.ts`). For anything else, such as failing only some jobs, pass your own producer to `withJobProducer()`.

Store files through `fileStore` (`~/lib/storage.server`), not the S3 SDK: tests keep them in memory, emptied before each test.

In a component test, don't mock `directUpload()`: `fakeDirectUploads()` from `@ballast-js/attachments/client/testing` fakes the requests it makes.

## Better Auth

Don't mock `~/lib/auth.server` or `~/lib/auth-user.server`. The first is aliased to a fake (`app/test/auth.ts`, `@ballast-js/auth/testing`'s `fakeAuth()`), signed out before each test:

```ts
import { auth } from "~/test/auth";

auth.signIn({ user: { id: "u1" }, session: { id: "s1" } });
auth.api.changePassword.mockResolvedValue(result);
```

Every `auth.api` method but `getSession`, and `auth.handler`, rejects until a test gives it a result. `getUserWithRoles` is real, so insert the user and roles it should find.

In the browser, `~/lib/auth-client` is aliased to a double (`app/test/authClient.ts`), since the real client builds its methods on the fly and they can't be spied on:

```ts
import { authClient } from "~/test/authClient";

authClient.signIn.email.mockResolvedValue({ error: null });
```

For other browser APIs, run the real code and stub what it reaches: `vi.stubGlobal("fetch", ...)` for requests, or `PublicKeyCredential` for passkey support.

## Component tests for rendered UI (`.component.test.tsx`)

Use `createRoutesStub` from `react-router` and `@testing-library/react` to render route components with injected loader data. This avoids mocking react-router or UI components entirely.

```tsx
// @vitest-environment happy-dom   ← required for DOM rendering
import { createRoutesStub } from "react-router";
import { render, screen } from "@testing-library/react";

const Stub = createRoutesStub([
  {
    path: "/admin/users/:userId",
    // @ts-expect-error: Route.ComponentProps matches type doesn't align with stub
    Component: UserDetail,
    HydrateFallback: () => null, // suppresses hydration warning
    loader: () => ({ user: mockUser, currentUserId: "u1" }),
  },
]);
render(<Stub initialEntries={["/admin/users/u2"]} />);
await screen.findByText("Bob Smith"); // findBy* is async — wait for loader
```

Only mock server-side deps that can't run in happy-dom. `~/lib/db` doesn't need it (it is aliased to `~/test/db`, which doesn't connect until `setupDb()`), and schema and drizzle-orm imports are pure JS objects.

## Caveats

- **`+types/` imports**: React Router auto-generates types into `.react-router/types/`. A custom Vite plugin in `vitest.config.ts` redirects any `+types/` import to `__mocks__/empty-module.ts` since Vite doesn't understand TypeScript's `rootDirs`.
- **Yarn PnP**: peer dependencies of test packages must be declared explicitly. If a test fails with "tried to access X but it isn't provided", run `yarn add -D X`.
- **Cleanup**: `afterEach(cleanup)` is registered in `vitest.setup.ts` because Vitest globals aren't enabled, so `@testing-library/react` can't auto-register it.

## Testing conventions

- Use `userEvent` (not `fireEvent`) in React component tests.
- Never start the dev server against real local data for verification — always use the disposable `songwriters_in_seattle_playwright` fixture database (`yarn dev:playwright`).
- Run the full test suite plus `tsc --noEmit` before opening any PR.
