import { ServerValidateError } from "@tanstack/react-form-remix";
import { ZodError } from "zod";

/**
 * Shared catch tail for actions using the Zod + TanStack Form pattern:
 * a ServerValidateError yields its formState for the caller to return as
 * `{ someFormStateKey: formStateFromError(e) }` so the form can rehydrate;
 * a ZodError after successful validation is a programming error and fails
 * loud; anything else rethrows untouched.
 *
 * Lives in its own module (not form-utils.server.ts) so route tests that
 * mock the mail module don't accidentally erase it.
 */
export function formStateFromError(e: unknown) {
  if (e instanceof ServerValidateError) {
    return e.formState;
  }
  if (e instanceof ZodError) {
    throw new Error(e.message);
  }
  throw e;
}

/**
 * What an action returns to show a form-level error, as `{ formState }` for
 * the form to rehydrate. `errorMap.onServer` is what keeps the message on
 * screen: TanStack Form re-derives `errors` from `errorMap`, so a state with
 * only `errors` flashes and then disappears. (createServerValidate builds the
 * same shape for its own errors.)
 */
export function formLevelError(message: string) {
  return {
    formState: {
      errors: [message],
      errorMap: { onServer: message },
      values: {},
    },
  };
}
