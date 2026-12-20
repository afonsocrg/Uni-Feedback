-- Perks copy in English (prds/content_translation.md convention): the Portuguese column stays the
-- source, `*_en` is nullable and the page falls back to Portuguese when it's NULL. Partner and
-- location names are brands and places: one column. Category names already have name_pt/name_en.
-- Re-runnable.

ALTER TABLE perks.promotions ADD COLUMN IF NOT EXISTS title_en text;
ALTER TABLE perks.promotions ADD COLUMN IF NOT EXISTS badge_en text;
ALTER TABLE perks.promotions ADD COLUMN IF NOT EXISTS rules_en text;
ALTER TABLE perks.promotions ADD COLUMN IF NOT EXISTS how_to_redeem_en text;
ALTER TABLE perks.partner_locations ADD COLUMN IF NOT EXISTS notes_en text;
