-- A promotion can have several photos (Afonso, 2026-12-23, D89): `image_urls` replaces `image_url`.
-- An ordered list, first one first; empty shows no photos. A list on the promotion and not a table:
-- a photo has nothing of its own (no caption, no status). Six at most, so the page stays light.
-- Carries the existing photos over. Re-runnable.

ALTER TABLE perks.promotions ADD COLUMN IF NOT EXISTS image_urls text[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'perks' AND table_name = 'promotions' AND column_name = 'image_url'
  ) THEN
    UPDATE perks.promotions SET image_urls = ARRAY[image_url]
    WHERE image_url IS NOT NULL AND image_urls = '{}';
    ALTER TABLE perks.promotions DROP COLUMN image_url;
  END IF;
END $$;

ALTER TABLE perks.promotions DROP CONSTRAINT IF EXISTS promotions_image_urls_check;
ALTER TABLE perks.promotions ADD CONSTRAINT promotions_image_urls_check
  CHECK (cardinality(image_urls) <= 6 AND array_position(image_urls, NULL) IS NULL);
