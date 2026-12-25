import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { randomUUID } from "crypto";
import { env } from "~/lib/env";
import { ownBucketPrefix } from "~/lib/storage.server";

const FETCH_TIMEOUT_MS = 5000;
// Real avatar photos are tiny (a few hundred KB at most) — this is a safety
// cap against a misbehaving/malicious URL, not a real-world limit.
const MAX_BYTES = 5 * 1024 * 1024;

const CONTENT_TYPE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

/**
 * Downloads an external avatar (a Google/Facebook OAuth profile photo URL)
 * and re-hosts it in our own S3 bucket, returning the new public URL — or
 * null if caching wasn't possible or necessary, in which case the caller
 * should just keep using the original URL.
 *
 * better-auth's default behavior is to store whatever photo URL the OAuth
 * provider hands back and hotlink it directly. That's fine for a single
 * avatar, but Google's photo CDN (lh3.googleusercontent.com) rate-limits a
 * browser loading many different users' photos in one burst — observed as
 * 429s on the member directory (#337), which renders up to two dozen
 * avatars at once. Provider photo URLs can also expire/rotate on their own.
 * Caching once, at account creation, avoids both.
 */
export async function cacheExternalAvatar(
  imageUrl: string | null | undefined,
): Promise<string | null> {
  return rehostExternalImage(imageUrl);
}

/**
 * The same download-and-re-host for any image that isn't in our bucket: an
 * avatar, or a banner whose URL points at another bucket (a staging database
 * copied from production). `keyPrefix` says where in the bucket it goes, and
 * `maxBytes` caps what's fetched.
 */
export async function rehostExternalImage(
  imageUrl: string | null | undefined,
  {
    keyPrefix = "avatars",
    maxBytes = MAX_BYTES,
  }: { keyPrefix?: string; maxBytes?: number } = {},
): Promise<string | null> {
  if (!imageUrl) return null;
  if (!/^https?:\/\//.test(imageUrl)) return null;
  if (imageUrl.startsWith(ownBucketPrefix())) return null;

  let response: Response;
  try {
    response = await fetch(imageUrl, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`Failed to fetch external avatar ${imageUrl}:`, err);
    return null;
  }
  if (!response.ok) return null;

  const contentType = response.headers.get("content-type")?.split(";")[0];
  const ext = contentType ? CONTENT_TYPE_EXTENSIONS[contentType] : undefined;
  if (!contentType || !ext) return null;

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) return null;

  const key = `${keyPrefix}/${randomUUID()}.${ext}`;
  try {
    const s3 = new S3Client({ region: env.AWS_REGION });
    await s3.send(
      new PutObjectCommand({
        Bucket: env.AWS_S3_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      }),
    );
  } catch (err) {
    console.error(`Failed to upload cached avatar to S3 (${imageUrl}):`, err);
    return null;
  }

  return `${ownBucketPrefix()}${key}`;
}
