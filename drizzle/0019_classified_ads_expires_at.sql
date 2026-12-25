-- Added nullable and backfilled before NOT NULL so it applies to a database
-- that already has ads: each gets a 30-day term from when it was posted.
ALTER TABLE "classified_ads" ADD COLUMN "expires_at" timestamp;--> statement-breakpoint
UPDATE "classified_ads" SET "expires_at" = "created_at" + interval '30 days';--> statement-breakpoint
ALTER TABLE "classified_ads" ALTER COLUMN "expires_at" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "classified_ads_status_expires_at_idx" ON "classified_ads" USING btree ("status","expires_at");
