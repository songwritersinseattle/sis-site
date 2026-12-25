-- Contract step of the zone-aware event times rollout (#389, #406).
--
-- Irreversible: the dropped columns cannot be restored from the instants
-- (events.date/start_time/end_time) or the recurrence columns
-- (event_series.rrule) without the pre-migration database. The SET NOT NULL
-- statements fail, aborting the migration before anything is dropped, if any
-- event still has no instants.
--
-- The trigger from 0012 recomputed starts_at/ends_at from the columns being
-- dropped; it has to go first, because a trigger on specific columns blocks
-- dropping them.
DROP TRIGGER events_sync_instants ON events;--> statement-breakpoint
DROP FUNCTION events_sync_instants();--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "starts_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "ends_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "event_series" DROP COLUMN "rrule";--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "date";--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "start_time";--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "end_time";
