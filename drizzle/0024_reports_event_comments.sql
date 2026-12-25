ALTER TABLE "reports" DROP CONSTRAINT "reports_kind_valid";--> statement-breakpoint
ALTER TABLE "reports" DROP CONSTRAINT "reports_target_matches_kind";--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "event_comment_id" integer;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_event_comment_id_event_comments_id_fk" FOREIGN KEY ("event_comment_id") REFERENCES "public"."event_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_eventCommentId_reporterId_unique" UNIQUE("event_comment_id","reporter_id");--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_kind_valid" CHECK (kind in ('classified_ad', 'message', 'conversation', 'event_comment'));--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_matches_kind" CHECK (("reports"."kind" = 'classified_ad') = ("reports"."classified_ad_id" is not null)
        and ("reports"."kind" = 'message') = ("reports"."message_id" is not null)
        and ("reports"."kind" = 'conversation') = ("reports"."conversation_id" is not null)
        and ("reports"."kind" = 'event_comment') = ("reports"."event_comment_id" is not null));
--> statement-breakpoint
-- Move existing comment reports across.
INSERT INTO "reports" ("kind", "event_comment_id", "reporter_id", "reason", "resolved", "created_at")
SELECT 'event_comment', "comment_id", "reporter_id", "reason", "resolved", "created_at"
FROM "event_comment_reports"
ORDER BY "id";--> statement-breakpoint
ALTER TABLE "event_comment_reports" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "event_comment_reports" CASCADE;--> statement-breakpoint