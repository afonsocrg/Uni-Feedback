-- Student clubs become a directory of every student union and club we know of (outreach
-- contacts), not only the partners shown on the site.
--
-- - `is_partner`: shown on the landing and supporters pages. Until now `is_active` decided that;
--   `is_active` now only says the club still exists (a dead club is kept, not deleted).
-- - `type`: 'union', 'degree_club' (one núcleo per degree, like NEIIST) or 'club' (interest
--   clubs: investment, debate, ELSA, ...). Outreach goes to unions and degree clubs.
-- - `institution`: the school's acronym when its faculty is not on the site yet (faculty_id is
--   NULL), or the university for a university-wide union ('Iscte'). Set faculty_id when the
--   faculty is onboarded.
-- - `notes`: contact caveats (old email, staff address, Instagram only, ...).
--
-- Re-runnable.

ALTER TABLE "student_clubs" ADD COLUMN IF NOT EXISTS "is_partner" boolean NOT NULL DEFAULT false;
ALTER TABLE "student_clubs" ADD COLUMN IF NOT EXISTS "institution" text;
ALTER TABLE "student_clubs" ADD COLUMN IF NOT EXISTS "notes" text;

-- Backfill: every club shown today stays shown. On 2026-12-09 prod had ids 1 to 20, all partners;
-- the id bound keeps a re-run from promoting clubs imported later.
UPDATE "student_clubs" SET "is_partner" = true WHERE "is_active" = true AND "id" <= 20;

-- The degree clubs among them (all but the two unions, SEntInnov and the Nova Tech Club).
UPDATE "student_clubs" SET "type" = 'degree_club'
WHERE "id" IN (3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 17, 18, 20) AND "type" = 'club';
