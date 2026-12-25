import { errors } from "~/lib/errors";
import { DrizzleQueryError } from "drizzle-orm";

type Level = "debug" | "info" | "warn" | "error";

/**
 * better-auth's `logger.log`. It catches many of its own failures, logs them
 * and redirects with a bare error code, so without this they reach CloudWatch
 * and nothing else. Only errors that carry an exception are reported: it also
 * logs a wrong password or an unknown email at "error", without one.
 */
export function logAuthMessage(
  level: Level,
  message: string,
  ...args: unknown[]
) {
  console[level](`[Better Auth] ${message}`, ...args);
  if (level !== "error") return;

  const error = args.find((arg) => arg instanceof Error);
  if (!error) return;

  const context = { tags: { area: "auth" } };
  if (error instanceof DrizzleQueryError) {
    // Its message lists the bound values, which for these tables include
    // session tokens and password hashes.
    errors.report(error.cause ?? new Error("Auth query failed"), {
      ...context,
      extra: { query: error.query },
    });
    return;
  }
  errors.report(error, context);
}
