import type { ComponentProps } from "react";
import type { Form as RadixForm } from "radix-ui";
import { Form } from "~/components/forms/Forms";
import { Button } from "~/components/ui/Button";
import { useHydrated } from "~/lib/hooks/useHydrated";

/**
 * The form and submit button for a form handled entirely by an `onSubmit`
 * handler. Until React hydrates, the browser would submit it natively, which
 * for a form with no method is a GET with every field, passwords included, in
 * the URL. So the button stays disabled until then (which also stops Enter
 * from submitting), and anything that submits the form regardless sends a
 * POST. Use the two together.
 */
export function ClientSubmitForm(props: RadixForm.FormProps) {
  return <Form method="post" {...props} />;
}

export function ClientSubmitButton({
  disabled,
  ...props
}: Omit<ComponentProps<typeof Button>, "type">) {
  const hydrated = useHydrated();
  return <Button {...props} type="submit" disabled={disabled || !hydrated} />;
}
