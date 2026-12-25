ALTER TABLE "reports" DROP CONSTRAINT "reports_kind_valid";--> statement-breakpoint
ALTER TABLE "reports" DROP CONSTRAINT "reports_target_matches_kind";--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "message_id" integer;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "conversation_id" integer;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_messageId_reporterId_unique" UNIQUE("message_id","reporter_id");--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_conversationId_reporterId_unique" UNIQUE("conversation_id","reporter_id");--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_kind_valid" CHECK (kind in ('classified_ad', 'message', 'conversation'));--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_matches_kind" CHECK (("reports"."kind" = 'classified_ad') = ("reports"."classified_ad_id" is not null)
        and ("reports"."kind" = 'message') = ("reports"."message_id" is not null)
        and ("reports"."kind" = 'conversation') = ("reports"."conversation_id" is not null));
--> statement-breakpoint
-- Move existing message reports across. A message report drops its
-- denormalized conversation_id (it's derivable through the message); a
-- whole-conversation report keeps it.
INSERT INTO "reports" ("kind", "message_id", "conversation_id", "reporter_id", "reason", "resolved", "created_at")
SELECT
	CASE WHEN "message_id" IS NULL THEN 'conversation' ELSE 'message' END,
	"message_id",
	CASE WHEN "message_id" IS NULL THEN "conversation_id" END,
	"reporter_id",
	"reason",
	"resolved",
	"created_at"
FROM "message_reports"
ORDER BY "id";--> statement-breakpoint
ALTER TABLE "message_reports" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "message_reports" CASCADE;--> statement-breakpoint