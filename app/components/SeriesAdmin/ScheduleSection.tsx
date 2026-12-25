import { FormErrors } from "~/components/forms/FormErrors";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { formOptions, useStore } from "@tanstack/react-form";
import { useState } from "react";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";
import z from "zod";
import { Box } from "~/components/ui/Box";
import { TextButton } from "~/components/ui/TextButton";
import { useAppForm } from "~/lib/form-contexts";
import {
  buildRRule,
  describeRRule,
  seriesRecurrence,
  seriesRRule,
} from "~/lib/events/schedule";
import { timeInputValue } from "~/lib/events/eventTime";
import type { eventSeries } from "~/lib/db/schema";
import { formatEventTime } from "~/lib/dateFormat";
import {
  DEFAULT_EVENT_TIME_ZONE,
  isValidTimeZone,
  timeZoneOptions,
} from "~/lib/events/eventTime";

// ── Schema ────────────────────────────────────────────────────────────────────

export const scheduleFormSchema = z.object({
  freq: z.enum(["weekly", "monthly"]),
  day: z.string(),
  ordinal: z.string(),
  interval: z.string().default("1"),
  anchorDate: z.string().default(""),
  until: z.string().default(""),
  startTime: z.string().min(1, "Start time is required"),
  endTime: z.string().min(1, "End time is required"),
  timeZone: z
    .string()
    .refine(isValidTimeZone, "Choose a valid time zone")
    // Absent from a stale client's submission: leave the stored zone alone.
    .optional(),
});

export const scheduleFormOptions = formOptions({
  defaultValues: {
    freq: "monthly" as "weekly" | "monthly",
    day: "SA",
    ordinal: "2",
    interval: "1",
    anchorDate: "",
    until: "",
    startTime: "",
    endTime: "",
    timeZone: DEFAULT_EVENT_TIME_ZONE,
  } as z.infer<typeof scheduleFormSchema>,
});

// ── Helpers ───────────────────────────────────────────────────────────────────

const DAYS = [
  { value: "SU", label: "Sunday" },
  { value: "MO", label: "Monday" },
  { value: "TU", label: "Tuesday" },
  { value: "WE", label: "Wednesday" },
  { value: "TH", label: "Thursday" },
  { value: "FR", label: "Friday" },
  { value: "SA", label: "Saturday" },
];

const ORDINALS = [
  { value: "1", label: "1st" },
  { value: "2", label: "2nd" },
  { value: "3", label: "3rd" },
  { value: "4", label: "4th" },
  { value: "-1", label: "Last" },
];

type ScheduleSeries = Pick<
  typeof eventSeries.$inferSelect,
  | "recurrenceFreq"
  | "recurrenceWeekday"
  | "recurrenceOrdinal"
  | "recurrenceInterval"
  | "recurrenceAnchorDate"
  | "recurrenceUntil"
  | "startTime"
  | "endTime"
  | "timeZone"
>;

function parseToFormValues(
  series: ScheduleSeries,
): z.infer<typeof scheduleFormSchema> {
  const parsed = seriesRecurrence(series);
  return {
    ...(parsed
      ? {
          freq: parsed.freq,
          day: parsed.day,
          ordinal: String(parsed.ordinal),
          interval: String(parsed.interval),
          anchorDate: parsed.anchorDate ?? "",
          until: parsed.until ?? "",
        }
      : {
          freq: scheduleFormOptions.defaultValues.freq,
          day: scheduleFormOptions.defaultValues.day,
          ordinal: scheduleFormOptions.defaultValues.ordinal,
          interval: scheduleFormOptions.defaultValues.interval,
          anchorDate: scheduleFormOptions.defaultValues.anchorDate,
          until: scheduleFormOptions.defaultValues.until,
        }),
    startTime: timeInputValue(series.startTime),
    endTime: timeInputValue(series.endTime),
    timeZone: series.timeZone,
  };
}

// ── Component ─────────────────────────────────────────────────────────────────

type Props = {
  series: ScheduleSeries;
};

export function ScheduleSection({ series }: Props) {
  const { fetcher, result, saved, errors } = useFormFetcher();
  const [editing, setEditing] = useState(false);
  const recurrenceRRule = seriesRRule(series);

  const form = useAppForm({
    ...scheduleFormOptions,
    defaultValues: parseToFormValues(series),
    onSubmit: ({ value }) =>
      fetcher.submit(
        { ...scheduleFormSchema.encode(value), _action: "updateSchedule" },
        { method: "POST" },
      ),
  });

  // Stay open until the save is accepted, so a rejected one can be corrected.
  useWhenChanged(result, (latest) => {
    if (latest?.ok) setEditing(false);
  });

  const formValues = useStore(form.store, (state) => state.values);
  const intervalNum = Number(formValues.interval) || 1;
  const builtRRule =
    intervalNum > 1 && !formValues.anchorDate
      ? null
      : buildRRule({
          freq: formValues.freq,
          day: formValues.day,
          ordinal: Number(formValues.ordinal),
          interval: intervalNum,
          until: formValues.until || undefined,
          anchorDate: formValues.anchorDate || undefined,
        });

  function handleCancel() {
    setEditing(false);
    fetcher.reset();
    const current = parseToFormValues(series);
    form.setFieldValue("freq", current.freq);
    form.setFieldValue("day", current.day);
    form.setFieldValue("ordinal", current.ordinal);
    form.setFieldValue("interval", current.interval);
    form.setFieldValue("anchorDate", current.anchorDate);
    form.setFieldValue("until", current.until);
    form.setFieldValue("startTime", current.startTime);
    form.setFieldValue("endTime", current.endTime);
    form.setFieldValue("timeZone", current.timeZone);
  }

  return (
    <Box>
      <h3 className="font-serif text-xl font-bold mb-4">Schedule</h3>
      {editing ? (
        <form.AppForm>
          <form.Form method="post">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="text-sm font-medium">Every</span>

              <form.AppField
                name="interval"
                children={(field) => (
                  <input
                    type="number"
                    min="1"
                    name={field.name}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    className="border-2 border-black bg-white px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-black text-sm w-16"
                  />
                )}
              />

              <form.AppField
                name="freq"
                children={(field) => (
                  <field.SelectInput
                    options={[
                      {
                        value: "weekly",
                        label: intervalNum > 1 ? "weeks" : "week",
                      },
                      {
                        value: "monthly",
                        label: intervalNum > 1 ? "months" : "month",
                      },
                    ]}
                  />
                )}
              />

              {formValues.freq === "monthly" && (
                <>
                  <span className="text-sm font-medium">on the</span>
                  <form.AppField
                    name="ordinal"
                    children={(field) => (
                      <field.SelectInput options={ORDINALS} />
                    )}
                  />
                </>
              )}

              {formValues.freq === "weekly" && (
                <span className="text-sm font-medium">on</span>
              )}

              <form.AppField
                name="day"
                children={(field) => <field.SelectInput options={DAYS} />}
              />
            </div>

            {intervalNum > 1 && (
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className="text-sm font-medium">Starting on</span>
                <form.AppField
                  name="anchorDate"
                  children={(field) => (
                    <input
                      type="date"
                      name={field.name}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                      className="border-2 border-black bg-white px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-black text-sm"
                    />
                  )}
                />
                <span className="text-sm text-gray-500">
                  (fixes which{" "}
                  {formValues.freq === "weekly" ? "weeks" : "months"} the
                  schedule falls on)
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="text-sm font-medium">Ends on</span>
              <form.AppField
                name="until"
                children={(field) => (
                  <input
                    type="date"
                    name={field.name}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    className="border-2 border-black bg-white px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-black text-sm"
                  />
                )}
              />
              <span className="text-sm text-gray-500">
                (leave blank for no end date)
              </span>
            </div>

            <p className="text-sm text-gray-600 mb-4 italic">
              {builtRRule
                ? describeRRule(builtRRule)
                : "Enter a starting date to preview the schedule."}
            </p>

            <div className="flex gap-4 mb-3">
              <form.AppField
                name="startTime"
                children={(field) => (
                  <field.TextField label="Start time" type="time" />
                )}
              />
              <form.AppField
                name="endTime"
                children={(field) => (
                  <field.TextField label="End time" type="time" />
                )}
              />
            </div>

            <form.AppField
              name="timeZone"
              children={(field) => (
                <field.SelectField
                  label="Time zone"
                  helpText="The times above are in this zone. Events already created keep the zone they were created with; new ones copy this."
                  options={timeZoneOptions()}
                />
              )}
            />

            <FormErrors errors={errors} />

            <div className="flex items-center gap-3">
              <form.SubmitButton>Save Schedule</form.SubmitButton>
              <TextButton size="sm" onClick={handleCancel}>
                Cancel
              </TextButton>
            </div>
          </form.Form>
        </form.AppForm>
      ) : (
        <div className="flex items-center gap-4">
          <div className="text-sm">
            {recurrenceRRule ? (
              <span className="font-medium">
                {describeRRule(recurrenceRRule)}
              </span>
            ) : (
              <span className="text-gray-500">No schedule set</span>
            )}
            {(series.startTime || series.endTime) && (
              <span className="text-gray-600 ml-2">
                {[
                  series.startTime && formatEventTime(series.startTime),
                  series.endTime && formatEventTime(series.endTime),
                ]
                  .filter(Boolean)
                  .join(" – ")}
                {series.timeZone !== DEFAULT_EVENT_TIME_ZONE && (
                  <span className="ml-1">({series.timeZone})</span>
                )}
              </span>
            )}
          </div>
          <TextButton size="sm" onClick={() => setEditing(true)}>
            Edit
          </TextButton>
          {saved && <span className="text-green-700 text-sm">Saved!</span>}
        </div>
      )}
    </Box>
  );
}
