import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { formOptions } from "@tanstack/react-form";
import { InferSelectModel } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import z from "zod";
import { SingleImageEditor } from "~/components/SingleImageEditor";
import { Box } from "~/components/ui/Box";
import { ATTACHMENT_DEFINITIONS } from "~/lib/attachments";
import { locationSchema, LocationValue } from "~/lib/events/location";
import { onlineUrlCodec } from "~/lib/events/onlineDetails";
import { eventSeries } from "~/lib/db/schema";
import { useAppForm } from "~/lib/form-contexts";
import { jsonCodec, stringOrNullCodec } from "~/lib/zod-utils";

export const seriesInfoFormSchema = createInsertSchema(eventSeries, {
  location: jsonCodec(locationSchema),
  slug: stringOrNullCodec,
  onlineUrl: onlineUrlCodec,
  onlineInstructions: stringOrNullCodec,
  isPublic: z.enum(["true", "false"]).default("true"),
  isActive: z.enum(["true", "false"]).default("true"),
}).pick({
  name: true,
  slug: true,
  isPublic: true,
  isActive: true,
  location: true,
  description: true,
  onlineUrl: true,
  onlineInstructions: true,
});

export const seriesInfoFormOptions = formOptions({
  defaultValues: {
    name: "",
    slug: null,
    isPublic: "true",
    isActive: "true",
    location: null,
    description: "",
    onlineUrl: null,
    onlineInstructions: null,
  } as z.infer<typeof seriesInfoFormSchema>,
});

type Props = {
  series: InferSelectModel<typeof eventSeries>;
  bannerImage: string | null;
};

export function SeriesInfoForm({ series, bannerImage }: Props) {
  const { fetcher, saved, errors } = useFormFetcher();

  const form = useAppForm({
    ...seriesInfoFormOptions,
    defaultValues: {
      name: series.name ?? "",
      slug: series.slug ?? null,
      isPublic: series.isPublic ? "true" : "false",
      isActive: series.isActive ? "true" : "false",
      location: (series.location ?? null) as LocationValue,
      description: series.description ?? "",
      onlineUrl: series.onlineUrl ?? null,
      onlineInstructions: series.onlineInstructions ?? null,
    } as z.infer<typeof seriesInfoFormSchema>,
    onSubmit: ({ value }) =>
      fetcher.submit(
        { ...seriesInfoFormSchema.encode(value), _action: "updateSeries" },
        { method: "POST" },
      ),
  });

  return (
    <Box className="mb-6">
      <h2 className="font-serif text-2xl font-bold mb-4">{series.name}</h2>
      <form.AppForm>
        <form.Form method="post">
          <input type="hidden" name="_action" value="updateSeries" />

          <form.AppField
            name="name"
            children={(field) => <field.TextField label="Name" required />}
          />

          <form.AppField
            name="slug"
            children={(field) => (
              <field.TextField
                label="Slug"
                required
                helpText={`Used in the public URL: /series/${field.state.value || "<slug>"}`}
              />
            )}
          />

          <form.AppField
            name="isPublic"
            children={(field) => (
              <field.SelectField
                label="Visibility"
                helpText="Private series have no public page and aren't offered on /showcases."
                options={[
                  { value: "true", label: "Public" },
                  { value: "false", label: "Private" },
                ]}
              />
            )}
          />

          <form.AppField
            name="isActive"
            children={(field) => (
              <field.SelectField
                label="Status"
                helpText="Inactive series are hidden from the event series listing page."
                options={[
                  { value: "true", label: "Active" },
                  { value: "false", label: "Inactive" },
                ]}
              />
            )}
          />

          <form.AppField
            name="location"
            children={(field) => <field.LocationPickerField label="Location" />}
          />

          <form.AppField
            name="onlineUrl"
            children={(field) => (
              <field.TextField
                label="Online join link"
                type="url"
                helpText="For virtual or hybrid events (Zoom, Google Meet, etc). Only shown to confirmed attendees and hosts. Individual events can override it."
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

          <SingleImageEditor
            label="Banner image"
            image={bannerImage}
            definition={ATTACHMENT_DEFINITIONS.event_series.banner}
            setAction="setBanner"
            removeAction="removeBanner"
          />

          <form.AppField
            name="description"
            children={(field) => (
              <field.MarkdownEditorField label="Description" />
            )}
          />

          <FormErrors errors={errors} />

          <div className="flex items-center gap-3">
            <form.SubmitButton>Save</form.SubmitButton>
            {saved && <span className="text-green-700 text-sm">Saved!</span>}
          </div>
        </form.Form>
      </form.AppForm>
    </Box>
  );
}
