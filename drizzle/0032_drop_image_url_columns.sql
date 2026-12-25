-- Banners are read from `banner` attachments only (#497), so the deprecated
-- image_url columns hold nothing anyone reads. Refuse to drop them while any
-- still has a banner that never became an attachment (the since-removed image
-- backfills adopted them, #505), so a missed one fails the migration loudly
-- instead of being lost. An event whose image_url is just a copy of its
-- series' needs no attachment of its own: the series' is the banner.
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg(unadopted.record, ', ' ORDER BY unadopted.record) INTO missing
  FROM (
    SELECT 'event_series ' || s.id AS record
    FROM event_series s
    WHERE s.image_url IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM attachments a
        WHERE a.record_type = 'event_series'
          AND a.record_id = s.id::text
          AND a.name = 'banner'
      )
    UNION ALL
    SELECT 'event ' || e.id AS record
    FROM events e
    LEFT JOIN event_series s ON s.id = e.series_id
    WHERE e.image_url IS NOT NULL
      AND e.image_url IS DISTINCT FROM s.image_url
      AND NOT EXISTS (
        SELECT 1 FROM attachments a
        WHERE a.record_type = 'event'
          AND a.record_id = e.id::text
          AND a.name = 'banner'
      )
  ) unadopted;

  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Refusing to drop image_url: these have an image_url but no banner attachment (attach each banner first): %', missing;
  END IF;
END
$$;--> statement-breakpoint
-- better-auth's own profile photo column, unread since photos moved onto
-- attachments: clear it for members whose photo has been adopted. One that
-- hasn't (an expired provider URL) keeps its value rather than lose its only
-- record of where the photo was.
UPDATE "user" SET "image" = NULL
WHERE "image" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM attachments a
    WHERE a.record_type = 'user'
      AND a.record_id = "user"."id"
      AND a.name = 'photo'
  );--> statement-breakpoint
ALTER TABLE "event_series" DROP COLUMN "image_url";--> statement-breakpoint
ALTER TABLE "events" DROP COLUMN "image_url";
