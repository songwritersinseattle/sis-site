ALTER TABLE "event_series" ADD COLUMN "time_zone" text DEFAULT 'America/Los_Angeles' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "time_zone" text DEFAULT 'America/Los_Angeles' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "ends_at" timestamp with time zone;
-- Backfill from the Pacific wall-clock text columns (#389). Every existing
-- row is Pacific, which is what time_zone just defaulted to. Postgres
-- resolves the two DST edge cases deterministically: a nonexistent local
-- time (the skipped hour in March) moves forward by the gap, e.g. 02:30
-- becomes 03:30 PDT, and an ambiguous one (the repeated hour in November)
-- resolves to standard time, the second occurrence. An end time earlier
-- than its start time means the event runs past midnight.
UPDATE "events" SET
  "starts_at" = ("date"::date + "start_time"::time) AT TIME ZONE "time_zone",
  "ends_at" = ("date"::date + "end_time"::time
    + CASE WHEN "end_time"::time < "start_time"::time THEN interval '1 day' ELSE interval '0' END
  ) AT TIME ZONE "time_zone"
WHERE "start_time" <> '' AND "end_time" <> '';
