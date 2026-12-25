ALTER TABLE "event_series" ALTER COLUMN "start_time" SET DATA TYPE time USING nullif(start_time, '')::time;--> statement-breakpoint
ALTER TABLE "event_series" ALTER COLUMN "start_time" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "event_series" ALTER COLUMN "end_time" SET DATA TYPE time USING nullif(end_time, '')::time;--> statement-breakpoint
ALTER TABLE "event_series" ALTER COLUMN "end_time" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "event_series" ADD COLUMN "recurrence_freq" text;--> statement-breakpoint
ALTER TABLE "event_series" ADD COLUMN "recurrence_weekday" text;--> statement-breakpoint
ALTER TABLE "event_series" ADD COLUMN "recurrence_ordinal" smallint;--> statement-breakpoint
ALTER TABLE "event_series" ADD COLUMN "recurrence_interval" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "event_series" ADD COLUMN "recurrence_anchor_date" date;--> statement-breakpoint
ALTER TABLE "event_series" ADD COLUMN "recurrence_until" date;--> statement-breakpoint
-- Backfill the recurrence columns from the stored RRULE string. The schedule
-- form only ever produced weekly / nth-weekday-of-the-month rules, with an
-- optional INTERVAL, UNTIL (a date, written as T000000Z) and a DTSTART that
-- anchors the phase when INTERVAL > 1.
UPDATE "event_series" SET
  "recurrence_freq" = lower(substring("rrule" from 'FREQ=(WEEKLY|MONTHLY)')),
  "recurrence_weekday" = substring("rrule" from 'BYDAY=-?[0-9]*([A-Z]{2})'),
  "recurrence_ordinal" = CASE
    WHEN "rrule" LIKE '%FREQ=MONTHLY%'
      THEN substring("rrule" from 'BYDAY=(-?[0-9]+)[A-Z]{2}')::smallint
  END,
  "recurrence_interval" = coalesce(substring("rrule" from 'INTERVAL=([0-9]+)')::smallint, 1),
  "recurrence_anchor_date" = to_date(substring("rrule" from 'DTSTART:([0-9]{8})'), 'YYYYMMDD'),
  "recurrence_until" = to_date(substring("rrule" from 'UNTIL=([0-9]{8})'), 'YYYYMMDD')
WHERE "rrule" IS NOT NULL;--> statement-breakpoint
-- Fail the migration, rather than silently dropping a schedule, if a rule is
-- one of the shapes the columns can't express.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "event_series"
    WHERE "rrule" IS NOT NULL
      AND ("recurrence_freq" IS NULL OR "recurrence_weekday" IS NULL)
  ) THEN
    RAISE EXCEPTION 'event_series has an rrule that does not fit the recurrence columns';
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "event_series" ADD CONSTRAINT "event_series_recurrence_shape" CHECK (coalesce((
        recurrence_freq is null
          and recurrence_weekday is null
          and recurrence_ordinal is null
          and recurrence_anchor_date is null
          and recurrence_until is null
          and recurrence_interval = 1
      ) or (
        recurrence_weekday in ('MO','TU','WE','TH','FR','SA','SU')
        and recurrence_interval >= 1
        and (recurrence_interval = 1 or recurrence_anchor_date is not null)
        and (
          (recurrence_freq = 'weekly' and recurrence_ordinal is null)
          or (recurrence_freq = 'monthly' and recurrence_ordinal in (1, 2, 3, 4, -1))
        )
      ), false));