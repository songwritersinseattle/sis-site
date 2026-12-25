ALTER TABLE "registrations" ADD COLUMN "attendance" text;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "attendance_recorded_at" timestamp;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "attendance_recorded_by" text;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_attendance_recorded_by_user_id_fk" FOREIGN KEY ("attendance_recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;