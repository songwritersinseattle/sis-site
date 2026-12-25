import { mergeForm } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import { useFetcher } from "react-router";
import { useAppForm } from "~/lib/form-contexts";

type Props = {
  mailingListOptIn: boolean;
};

export function MailingListPreferenceForm({ mailingListOptIn }: Props) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const saving = fetcher.state !== "idle";
  const saved = fetcher.state === "idle" && fetcher.data?.ok === true;

  const form = useAppForm({
    defaultValues: { mailingListOptIn },
    transform: useTransform(
      (baseForm) => mergeForm(baseForm, { values: { mailingListOptIn } }),
      [mailingListOptIn],
    ),
    onSubmit: ({ value }) => {
      const formData = new FormData();
      formData.set("_action", "updateMailingListPreference");
      formData.set("mailingListOptIn", String(value.mailingListOptIn));
      fetcher.submit(formData, { method: "post" });
    },
  });

  return (
    <form.AppForm>
      <form.Form noValidate>
        <form.AppField
          name="mailingListOptIn"
          children={(field) => (
            <field.CheckboxField label="Email me occasional updates from Songwriters in Seattle" />
          )}
        />
        <div className="flex items-center gap-3 mt-4">
          <form.SubmitButton disabled={saving} submittingContent="Saving…">
            Save
          </form.SubmitButton>
          {saved && <span className="text-green-700 text-sm">Saved!</span>}
        </div>
      </form.Form>
    </form.AppForm>
  );
}
