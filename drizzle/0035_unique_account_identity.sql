-- better-auth 1.7.0–1.7.2 didn't recognise the Google rows our 1.7 backfill had
-- labelled, and linked a second one. Keep each member's newest. A duplicate
-- spanning two members is left alone, so the constraint below fails loudly.
DELETE FROM "account" "older" USING "account" "newer" WHERE "older"."provider_id" = "newer"."provider_id" AND "older"."account_id" = "newer"."account_id" AND "older"."user_id" = "newer"."user_id" AND ("older"."created_at", "older"."id") < ("newer"."created_at", "newer"."id");--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_provider_id_account_id_unique" UNIQUE("provider_id","account_id");
