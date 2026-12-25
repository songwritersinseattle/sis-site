/**
 * Lists, and with --apply deletes, files in the uploads bucket that no blob,
 * variant or leftover user.image refers to (see
 * ~/lib/unreferencedUploads.server): uploads from before profile
 * photos and banners moved onto attachments that were never saved to a record.
 * Only files older than 7 days (override with --days N).
 *
 * Run it once per environment, and look at the list first: deleting a file
 * from the bucket can't be undone. Needs DATABASE_URL and AWS credentials
 * for the uploads bucket (AWS_S3_BUCKET, AWS_REGION).
 *
 * Dry-run by default — prints what would be deleted without deleting anything.
 * Pass --apply to actually delete.
 *
 * Run with:
 *   DATABASE_URL="postgres://..." yarn tsx scripts/purge-unreferenced-uploads.ts            # dry run
 *   DATABASE_URL="postgres://..." yarn tsx scripts/purge-unreferenced-uploads.ts --apply
 */
import "dotenv/config";
import { findUnreferencedUploads } from "../app/lib/unreferencedUploads.server";
import { fileStore } from "../app/lib/storage.server";

const apply = process.argv.includes("--apply");
const daysArg = process.argv.indexOf("--days");
const days = daysArg === -1 ? 7 : Number(process.argv[daysArg + 1]);
if (!Number.isFinite(days) || days < 1) {
  console.error("--days must be a number of at least 1");
  process.exit(1);
}

async function main() {
  const olderThan = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const keys = await findUnreferencedUploads({ olderThan });
  for (const key of keys) {
    console.log(`${apply ? "Deleting" : "[dry run] Would delete"} ${key}`);
    if (apply) await fileStore.delete(key);
  }
  console.log(
    `\n${apply ? "Deleted" : "Would delete"} ${keys.length} file(s) older than ${days} day(s).`,
  );
  if (!apply) console.log("Dry run only — re-run with --apply to delete.");
}

main()
  .catch((err) => {
    console.error("Failed:", err);
    process.exit(1);
  })
  .finally(() => process.exit(0));
