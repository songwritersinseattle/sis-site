ALTER TABLE "category_fields" ADD CONSTRAINT "category_fields_categoryId_sortOrder_unique" UNIQUE("category_id","sort_order");--> statement-breakpoint
ALTER TABLE "event_tier_fields" ADD CONSTRAINT "event_tier_fields_eventId_tierId_sortOrder_unique" UNIQUE("event_id","tier_id","sort_order");--> statement-breakpoint
ALTER TABLE "registration_tier_fields" ADD CONSTRAINT "registration_tier_fields_tierId_sortOrder_unique" UNIQUE("tier_id","sort_order");--> statement-breakpoint
ALTER TABLE "registration_tiers" ADD CONSTRAINT "registration_tiers_categoryId_sortOrder_unique" UNIQUE("category_id","sort_order");--> statement-breakpoint
ALTER TABLE "series_tier_fields" ADD CONSTRAINT "series_tier_fields_seriesId_tierId_sortOrder_unique" UNIQUE("series_id","tier_id","sort_order");