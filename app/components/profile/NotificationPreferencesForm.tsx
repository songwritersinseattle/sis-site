import { mergeForm } from "@tanstack/react-form";
import { useTransform } from "@tanstack/react-form-remix";
import { useFetcher } from "react-router";
import { useAppForm } from "~/lib/form-contexts";
import {
  ALL_NOTIFICATION_TYPES,
  NOTIFICATION_TYPES,
  type NotificationType,
} from "~/lib/notifications";

type Props = {
  enabledTypes: NotificationType[];
  // Which types to offer as checkboxes — defaults to all of them, but a
  // caller can narrow this (e.g. my-account/profile.tsx hiding admin-only
  // types like commentReported from members who could never receive them).
  visibleTypes?: NotificationType[];
};

export function NotificationPreferencesForm({
  enabledTypes,
  visibleTypes = ALL_NOTIFICATION_TYPES,
}: Props) {
  const fetcher = useFetcher<{ ok: boolean }>();
  const saving = fetcher.state !== "idle";
  const saved = fetcher.state === "idle" && fetcher.data?.ok === true;

  const form = useAppForm({
    defaultValues: { enabledTypes },
    transform: useTransform(
      (baseForm) => mergeForm(baseForm, { values: { enabledTypes } }),
      [enabledTypes],
    ),
    onSubmit: ({ value }) => {
      const formData = new FormData();
      formData.set("_action", "updateNotificationPreferences");
      for (const type of value.enabledTypes) {
        formData.append("enabledTypes", type);
      }
      fetcher.submit(formData, { method: "post" });
    },
  });

  return (
    <form.AppForm>
      <form.Form noValidate>
        <div className="space-y-2 mb-4">
          <form.AppField
            name="enabledTypes"
            children={(field) => (
              <field.CheckboxGroupField
                label="Email me when:"
                options={visibleTypes.map((type) => ({
                  value: type,
                  label: NOTIFICATION_TYPES[type].label,
                }))}
              />
            )}
          />
        </div>
        <div className="flex items-center gap-3">
          <form.SubmitButton disabled={saving} submittingContent="Saving…">
            Save
          </form.SubmitButton>
          {saved && <span className="text-green-700 text-sm">Saved!</span>}
        </div>
      </form.Form>
    </form.AppForm>
  );
}
