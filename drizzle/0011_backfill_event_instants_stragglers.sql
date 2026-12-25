-- Events written between migration 0010 (which added starts_at/ends_at and
-- backfilled them) and the app starting to write them itself (#403) have
-- NULL instants. Run the same backfill for just those rows (#389).
UPDATE "events" SET
  "starts_at" = ("date"::date + "start_time"::time) AT TIME ZONE "time_zone",
  "ends_at" = ("date"::date + "end_time"::time
    + CASE WHEN "end_time"::time < "start_time"::time THEN interval '1 day' ELSE interval '0' END
  ) AT TIME ZONE "time_zone"
WHERE "starts_at" IS NULL AND "start_time" <> '' AND "end_time" <> '';
