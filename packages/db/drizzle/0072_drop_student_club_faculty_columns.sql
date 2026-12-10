-- Drop the student club columns replaced by the link tables of 0071 (faculty_id, degree_id,
-- institution).
--
-- Apply only AFTER the code from 0071 is deployed: the old code selects these columns (Drizzle
-- `findMany` lists every column), so dropping them earlier breaks the landing and supporters pages.
-- Also after the workspace's outreach query and club loader read the link tables.
--
-- Re-runnable.

BEGIN;

-- Refuse if a club still has a faculty or degree that 0071 didn't carry over.
DO $$
DECLARE missing text;
BEGIN
  SELECT string_agg(c.id || ' ' || c.short_name, ', ') INTO missing
  FROM "student_clubs" c
  WHERE NOT EXISTS (SELECT 1 FROM "mtm_student_clubs__simges_units" m WHERE m.student_club_id = c.id)
     OR (c.degree_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM "mtm_student_clubs__degrees" d
          WHERE d.student_club_id = c.id AND d.degree_id = c.degree_id));
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'student clubs not carried over to the link tables: %', missing;
  END IF;
END $$;

ALTER TABLE "student_clubs" DROP COLUMN IF EXISTS "faculty_id";
ALTER TABLE "student_clubs" DROP COLUMN IF EXISTS "degree_id";
ALTER TABLE "student_clubs" DROP COLUMN IF EXISTS "institution";

COMMIT;
