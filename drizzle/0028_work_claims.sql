-- sweep_claims becomes work_claims, and its `sweep` column `scope`: a unit of
-- work can belong to a job or a webhook path as well as a sweep (#517). Renamed
-- in place, so claims already recorded (reminders already sent) carry over, and
-- the constraint and sequence names follow so they match what the schema would
-- create from scratch.
ALTER TABLE "sweep_claims" RENAME TO "work_claims";--> statement-breakpoint
ALTER TABLE "work_claims" RENAME COLUMN "sweep" TO "scope";--> statement-breakpoint
ALTER TABLE "work_claims" RENAME CONSTRAINT "sweep_claims_sweep_key_unique" TO "work_claims_scope_key_unique";--> statement-breakpoint
ALTER TABLE "work_claims" RENAME CONSTRAINT "sweep_claims_pkey" TO "work_claims_pkey";--> statement-breakpoint
ALTER SEQUENCE "sweep_claims_id_seq" RENAME TO "work_claims_id_seq";
