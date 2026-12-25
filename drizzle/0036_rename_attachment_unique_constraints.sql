-- The package that now defines these tables names columns explicitly, so its
-- generated unique-constraint names are snake_case ("blob_id") where the ones
-- here came from the TypeScript keys ("blobId"). Renaming is metadata only:
-- the constraints and their indexes are otherwise unchanged.
ALTER TABLE "attachments" RENAME CONSTRAINT "attachments_blobId_unique" TO "attachments_blob_id_unique";--> statement-breakpoint
ALTER TABLE "blob_variants" RENAME CONSTRAINT "blob_variants_blobId_name_unique" TO "blob_variants_blob_id_name_unique";
