-- Keep events.starts_at / ends_at in step with the wall-clock date, start
-- time, end time and time zone columns for as long as both exist (#389).
-- The app also writes them (syncEventInstants), but a trigger covers every
-- writer, including scripts and direct inserts, so the two can't drift. Drop
-- this along with the wall-clock columns in the contract step.
--
-- Same arithmetic as the 0010 backfill: Postgres's AT TIME ZONE resolves the
-- skipped and repeated DST hours the way eventTime.ts's localToInstant does,
-- and an end time before the start time means the event runs past midnight.
CREATE FUNCTION events_sync_instants() RETURNS trigger AS $$
BEGIN
  IF NEW.start_time <> '' AND NEW.end_time <> '' THEN
    NEW.starts_at := (NEW.date::date + NEW.start_time::time) AT TIME ZONE NEW.time_zone;
    NEW.ends_at := (NEW.date::date + NEW.end_time::time
      + CASE WHEN NEW.end_time::time < NEW.start_time::time THEN interval '1 day' ELSE interval '0' END
    ) AT TIME ZONE NEW.time_zone;
  ELSE
    NEW.starts_at := NULL;
    NEW.ends_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER events_sync_instants
  BEFORE INSERT OR UPDATE OF date, start_time, end_time, time_zone ON events
  FOR EACH ROW EXECUTE FUNCTION events_sync_instants();
