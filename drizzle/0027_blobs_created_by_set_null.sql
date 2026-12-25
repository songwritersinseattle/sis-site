ALTER TABLE "blobs" DROP CONSTRAINT "blobs_created_by_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "blobs" ALTER COLUMN "created_by_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "blobs" ADD CONSTRAINT "blobs_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;