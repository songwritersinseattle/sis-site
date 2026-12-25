import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { formOptions, useStore } from "@tanstack/react-form";
import { createInsertSchema } from "drizzle-zod";
import type { InferSelectModel } from "drizzle-orm";
import z from "zod";
import { SingleImageEditor } from "~/components/SingleImageEditor";
import { Box } from "~/components/ui/Box";
import { ATTACHMENT_DEFINITIONS } from "~/lib/attachments";
import { FieldInputs } from "~/components/forms/FieldInputs";
import { OptionalFieldGroup } from "~/components/SeriesAdmin/OptionalFieldGroup";
import { locationSchema, type LocationValue } from "~/lib/events/location";
import {
  DEFAULT_EVENT_TIME_ZONE,
  isValidTimeZone,
  timeZoneOptions,
} from "~/lib/events/eventTime";
import { onlineUrlCodec } from "~/lib/events/onlineDetails";
import { categoryFields, events } from "~/lib/db/schema";
import { useAppForm } from "~/lib/form-contexts";
import {
  jsonCodec,
  jsonOrEmptyCodec,
  stringOrNullCodec,
} from "~/lib/zod-utils";

type CategoryField = InferSelectModel<typeof categoryFields>;

export const eventInfoFormSchema = createInsertSchema(events, {
  location: jsonCodec(locationSchema),
  customFields: jsonOrEmptyCodec(z.record(z.string(), z.string().nullable())),
  onlineUrl: onlineUrlCodec,
  onlineInstructions: stringOrNullCodec,
  commentsEnabled: z.enum(["true", "false"]).default("true"),
  timeZone: z
    .string()
    .refine(isValidTimeZone, "Choose a valid time zone")
    // Absent from a stale client's submission: leave the stored zone alone.
    .optional(),
})
  .pick({
    title: true,
    description: true,
    location: true,
    timeZone: true,
    customFields: true,
    onlineUrl: true,
    onlineInstructions: true,
    commentsEnabled: true,
  })
  .extend({
    // Wall-clock times in the event's zone; the events table stores instants.
    startTime: z.string(),
    endTime: z.string(),
  });

export const eventInfoFormOptions = formOptions({
  defaultValues: {
    title: "",
    description: "",
    location: null,
    startTime: "",
    endTime: "",
    timeZone: DEFAULT_EVENT_TIME_ZONE,
    customFields: {},
    onlineUrl: null,
    onlineInstructions: null,
    commentsEnabled: "true",
  } as z.infer<typeof eventInfoFormSchema>,
});

/** What the event's series supplies when the event leaves a field blank. */
export type SeriesDefaults = {
  location: LocationValue;
  onlineUrl: string | null;
  onlineInstructions: string | null;
  imageUrl: string | null;
};

type Props = {
  heading: string;
  submitLabel: string;
  actionName: "createEvent" | "updateEvent";
  defaultValues: z.infer<typeof eventInfoFormSchema>;
  // The event's own banner, if it has one (see SingleImageEditor).
  bannerImage?: string | null;
  categoryFields?: CategoryField[];
  // Null/absent for an event with no series.
  seriesDefaults?: SeriesDefaults | null;
};

export function EventInfoForm({
  heading,
  submitLabel,
  actionName,
  defaultValues,
  bannerImage = null,
  categoryFields: fields = [],
  seriesDefaults = null,
}: Props) {
  const { fetcher, saved, errors } = useFormFetcher();

  const form = useAppForm({
    ...eventInfoFormOptions,
    defaultValues,
    onSubmit: ({ value }) =>
      fetcher.submit(
        { ...eventInfoFormSchema.encode(value), _action: actionName },
        { method: "POST" },
      ),
  });
  const hasLocation = useStore(
    form.store,
    (state) => state.values.location != null,
  );
  const hasOnlineDetails = useStore(
    form.store,
    (state) =>
      state.values.onlineUrl != null || state.values.onlineInstructions != null,
  );

  return (
    <Box className="mb-6">
      <h2 className="font-serif text-2xl font-bold mb-4">{heading}</h2>
      <form.AppForm>
        <form.Form method="post">
          <input type="hidden" name="_action" value={actionName} />

          <form.AppField
            name="title"
            children={(field) => <field.TextField label="Title" />}
          />

          <form.AppField
            name="description"
            children={(field) => (
              <field.MarkdownEditorField label="Description" />
            )}
          />

          <div className="flex gap-4">
            <div className="flex-1">
              <form.AppField
                name="startTime"
                children={(field) => (
                  <field.TextField label="Start time" type="time" />
                )}
              />
            </div>

            <div className="flex-1">
              <form.AppField
                name="endTime"
                children={(field) => (
                  <field.TextField label="End time" type="time" />
                )}
              />
            </div>
          </div>

          <form.AppField
            name="timeZone"
            children={(field) => (
              <field.SelectField
                label="Time zone"
                helpText="The start and end times above are in this zone."
                options={timeZoneOptions()}
              />
            )}
          />

          <OptionalFieldGroup
            title="Location"
            noun="location"
            hasValue={hasLocation}
            seriesDefault={
              seriesDefaults?.location ? (
                <p>{seriesDefaults.location.properties.name}</p>
              ) : null
            }
            onExpand={() =>
              form.setFieldValue("location", seriesDefaults?.location ?? null)
            }
            onClear={() => form.setFieldValue("location", null)}
          >
            <form.AppField
              name="location"
              children={(field) => (
                <field.LocationPickerField label="Location" />
              )}
            />
          </OptionalFieldGroup>

          <OptionalFieldGroup
            title="Online joining details"
            noun="online joining details"
            hasValue={hasOnlineDetails}
            seriesDefault={
              seriesDefaults?.onlineUrl ||
              seriesDefaults?.onlineInstructions ? (
                <>
                  {seriesDefaults.onlineUrl && (
                    <p className="break-all">{seriesDefaults.onlineUrl}</p>
                  )}
                  {seriesDefaults.onlineInstructions && (
                    <p className="whitespace-pre-line">
                      {seriesDefaults.onlineInstructions}
                    </p>
                  )}
                </>
              ) : null
            }
            onExpand={() => {
              form.setFieldValue(
                "onlineUrl",
                seriesDefaults?.onlineUrl ?? null,
              );
              form.setFieldValue(
                "onlineInstructions",
                seriesDefaults?.onlineInstructions ?? null,
              );
            }}
            onClear={() => {
              form.setFieldValue("onlineUrl", null);
              form.setFieldValue("onlineInstructions", null);
            }}
          >
            <form.AppField
              name="onlineUrl"
              children={(field) => (
                <field.TextField
                  label="Online join link"
                  type="url"
                  helpText="For virtual or hybrid events (Zoom, Google Meet, etc). Only shown to confirmed attendees and hosts."
                />
              )}
            />

            <form.AppField
              name="onlineInstructions"
              children={(field) => (
                <field.TextAreaField
                  label="Online join instructions"
                  helpText="Meeting ID, passcode, dial-in number, etc. Shown with the join link."
                />
              )}
            />
          </OptionalFieldGroup>

          <SingleImageEditor
            label="Banner image"
            image={bannerImage}
            inheritedImage={seriesDefaults?.imageUrl ?? null}
            definition={ATTACHMENT_DEFINITIONS.event.banner}
            setAction="setBanner"
            removeAction="removeBanner"
          />

          <form.AppField
            name="commentsEnabled"
            children={(field) => (
              <field.SelectField
                label="Comments"
                helpText="Disabling comments hides the form to post new ones — existing comments stay visible."
                options={[
                  { value: "true", label: "Enabled" },
                  { value: "false", label: "Disabled" },
                ]}
              />
            )}
          />

          {fields.length > 0 && (
            <Box variant="secondary" className="mb-4">
              <h3 className="text-xl font-bold mb-4">Category fields</h3>

              <form.AppField
                name="customFields"
                children={(field) => (
                  <FieldInputs
                    fields={fields}
                    value={field.state.value}
                    onChange={field.handleChange}
                  />
                )}
              />
            </Box>
          )}

          <FormErrors errors={errors} />

          <div className="flex items-center gap-3">
            <form.SubmitButton>{submitLabel}</form.SubmitButton>
            {saved && <span className="text-green-700 text-sm">Saved!</span>}
          </div>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}
