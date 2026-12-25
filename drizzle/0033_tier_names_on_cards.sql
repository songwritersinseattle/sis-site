ALTER TABLE "registration_tiers" ADD COLUMN "show_names_on_cards" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- The front page used to name the lineup of every approval tier (#561).
UPDATE "registration_tiers" SET "show_names_on_cards" = true WHERE "requires_approval";
