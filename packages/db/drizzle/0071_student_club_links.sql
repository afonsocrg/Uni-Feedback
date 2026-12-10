-- Student clubs link to schools and degrees, many to many.
--
-- A club belongs to one or more schools (a university-wide union belongs to all of them) and may
-- represent one or more degrees (NEIIST: LEIC-A, LEIC-T, MEIC). Until now that was one
-- `faculty_id`, one `degree_id` (never set) and an `institution` text for schools not on the site.
--
-- - `mtm_student_clubs__simges_units`: the schools. A school is a `simges_units` row (the national
--   registry, migration 0070), so a club at a school we don't cover is linked like any other, and
--   shows up under the faculty the day `simges_units.faculty_id` is set when it is onboarded.
--   `faculty_id` is set only for a unit that stands for several of our faculties (ISCTE's `ies/112`:
--   one registry unit, four of our schools), same rule as `mtm_degrees__partner_units`: a link's
--   faculty is `coalesce(m.faculty_id, u.faculty_id)`.
-- - `mtm_student_clubs__degrees`: the degrees a degree club represents (degrees on the site only).
-- - `faculty_student_clubs`: every (faculty, club) pair. "Clubs of faculty X" reads it.
--
-- Backfill from `faculty_id` and `institution` (mapping checked by hand on 2026-12-10 against
-- `simges_units`). The old columns stay until the code that reads them is gone (migration 0072).
--
-- Re-runnable, in one transaction (apply with psql -v ON_ERROR_STOP=1).

BEGIN;

CREATE TABLE IF NOT EXISTS "mtm_student_clubs__simges_units" (
  "id" serial PRIMARY KEY,
  "student_club_id" integer NOT NULL,
  "simges_unit_id" integer NOT NULL,
  -- Which of our faculties, when the unit stands for several (ISCTE's `ies/112`); NULL otherwise
  "faculty_id" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "mtm_student_clubs__simges_units_unique_idx"
  ON "mtm_student_clubs__simges_units" ("student_club_id", "simges_unit_id", coalesce("faculty_id", 0));
CREATE INDEX IF NOT EXISTS "mtm_student_clubs__simges_units_simges_unit_id_idx"
  ON "mtm_student_clubs__simges_units" ("simges_unit_id");
CREATE INDEX IF NOT EXISTS "mtm_student_clubs__simges_units_faculty_id_idx"
  ON "mtm_student_clubs__simges_units" ("faculty_id");
DO $$ BEGIN
  ALTER TABLE "mtm_student_clubs__simges_units" ADD CONSTRAINT "mtm_student_clubs__simges_units_student_club_id_student_clubs_id_fk"
    FOREIGN KEY ("student_club_id") REFERENCES "student_clubs"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "mtm_student_clubs__simges_units" ADD CONSTRAINT "mtm_student_clubs__simges_units_simges_unit_id_simges_units_id_fk"
    FOREIGN KEY ("simges_unit_id") REFERENCES "simges_units"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "mtm_student_clubs__simges_units" ADD CONSTRAINT "mtm_student_clubs__simges_units_faculty_id_faculties_id_fk"
    FOREIGN KEY ("faculty_id") REFERENCES "faculties"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "mtm_student_clubs__degrees" (
  "student_club_id" integer NOT NULL,
  "degree_id" integer NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "mtm_student_clubs__degrees_pk" PRIMARY KEY ("student_club_id", "degree_id")
);
CREATE INDEX IF NOT EXISTS "mtm_student_clubs__degrees_degree_id_idx"
  ON "mtm_student_clubs__degrees" ("degree_id");
DO $$ BEGIN
  ALTER TABLE "mtm_student_clubs__degrees" ADD CONSTRAINT "mtm_student_clubs__degrees_student_club_id_student_clubs_id_fk"
    FOREIGN KEY ("student_club_id") REFERENCES "student_clubs"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "mtm_student_clubs__degrees" ADD CONSTRAINT "mtm_student_clubs__degrees_degree_id_degrees_id_fk"
    FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE VIEW "faculty_student_clubs" AS
  SELECT DISTINCT coalesce(m.faculty_id, u.faculty_id) AS faculty_id, m.student_club_id
  FROM "mtm_student_clubs__simges_units" m
  JOIN "simges_units" u ON u.id = m.simges_unit_id
  WHERE coalesce(m.faculty_id, u.faculty_id) IS NOT NULL;

-- Backfill ------------------------------------------------------------------------------------

-- 1. Clubs with a faculty whose registry unit is known: the faculty's first unit (IST has two,
--    Alameda and Taguspark; either resolves to IST).
INSERT INTO "mtm_student_clubs__simges_units" ("student_club_id", "simges_unit_id")
SELECT c.id, (SELECT min(u.id) FROM "simges_units" u WHERE u.faculty_id = c.faculty_id)
FROM "student_clubs" c
WHERE c.faculty_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM "simges_units" u WHERE u.faculty_id = c.faculty_id)
ON CONFLICT DO NOTHING;

-- 2. Clubs at an Iscte school in Lisbon (IBS, ESPP, ECSH, ISTA): one registry unit, `ies/112`.
INSERT INTO "mtm_student_clubs__simges_units" ("student_club_id", "simges_unit_id", "faculty_id")
SELECT c.id, u.id, c.faculty_id
FROM "student_clubs" c
JOIN "simges_units" u ON u.simges_key = 'ies/112'
WHERE c.faculty_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "simges_units" x WHERE x.faculty_id = c.faculty_id)
ON CONFLICT DO NOTHING;

-- 3. University-wide Iscte clubs (AEISCTE, NEA): every Iscte school.
INSERT INTO "mtm_student_clubs__simges_units" ("student_club_id", "simges_unit_id", "faculty_id")
SELECT c.id, u.id, f.id
FROM "student_clubs" c
JOIN "simges_units" u ON u.simges_key = 'ies/112'
JOIN "faculties" f ON f.short_name IN ('IBS', 'ESPP', 'ECSH', 'ISTA')
WHERE c.faculty_id IS NULL AND c.institution = 'Iscte'
ON CONFLICT DO NOTHING;
INSERT INTO "mtm_student_clubs__simges_units" ("student_club_id", "simges_unit_id")
SELECT c.id, u.id
FROM "student_clubs" c
JOIN "simges_units" u ON u.simges_key = 'uo/380'
WHERE c.faculty_id IS NULL AND c.institution = 'Iscte'
ON CONFLICT DO NOTHING;

-- 4. Clubs at schools not on the site (on 2026-12-10), by `institution`.
INSERT INTO "mtm_student_clubs__simges_units" ("student_club_id", "simges_unit_id")
SELECT c.id, u.id
FROM "student_clubs" c
JOIN (VALUES
  ('Atlântica', 'ies/120'),
  ('Católica', 'ies/16'),
  ('Católica Direito', 'uo/249'),
  ('Católica FCH', 'uo/239'),
  ('Católica ICS', 'uo/256'),
  ('Católica IEP', 'uo/255'),
  ('Católica-Lisbon', 'uo/247'),
  ('Católica Medicina', 'uo/258'),
  ('Egas Moniz', 'ies/77'),
  ('ENSP', 'uo/187'),
  ('ESCE', 'uo/338'),
  ('ESCS', 'uo/313'),
  ('ESD', 'uo/311'),
  ('ESE', 'uo/336'),
  ('ESEL', 'uo/427'),          -- Escola Superior de Enfermagem de Lisboa, now ESEUL (ULisboa)
  ('ESELx', 'uo/312'),
  ('ESESFM', 'ies/57'),
  ('ESHTE', 'ies/117'),
  ('ESML', 'uo/314'),
  ('ESS', 'uo/340'),
  ('ESSCVP', 'ies/54'),
  ('ESSL', 'uo/318'),
  ('ESTBarreiro', 'uo/339'),
  ('ESTC', 'uo/315'),
  ('ESTSetúbal', 'uo/337'),
  ('FBAUL', 'uo/218'),
  ('FFUL', 'uo/221'),
  ('FMH', 'uo/226'),
  ('FMV', 'uo/225'),
  ('FPUL', 'uo/227'),
  ('IADE', 'ies/95'),          -- a school of Universidade Europeia, no unit of its own
  ('IGOT', 'uo/230'),
  ('IHMT', 'uo/185'),
  ('IPLuso', 'ies/123'),
  ('IPS', 'ies/33'),
  ('ISA', 'uo/231'),
  ('ISCAL', 'uo/316'),
  ('ISCE', 'ies/79'),
  ('ISCSP', 'uo/232'),
  ('ISEC Lisboa', 'ies/88'),
  ('ISEG', 'uo/233'),
  ('ISEL', 'uo/317'),
  ('ISG', 'ies/90'),
  ('ISPA', 'ies/103'),
  ('ISTEC', 'ies/107'),
  ('NOVA FCSH', 'uo/182'),
  ('NOVA Law', 'uo/189'),
  ('Piaget Almada', 'ies/122'),
  ('UAL', 'ies/15'),
  ('UE', 'ies/95'),            -- Universidade Europeia
  ('ULusíada', 'uo/267'),
  ('ULusófona', 'uo/274')
) AS map (institution, simges_key) ON map.institution = c.institution
JOIN "simges_units" u ON u.simges_key = map.simges_key
WHERE c.faculty_id IS NULL
ON CONFLICT DO NOTHING;

-- 5. Degrees: carry over `degree_id` (none set on 2026-12-10; kept for completeness).
INSERT INTO "mtm_student_clubs__degrees" ("student_club_id", "degree_id")
SELECT id, degree_id FROM "student_clubs" WHERE degree_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- Every club must have a school now: fail (and roll back) if one was missed.
DO $$
DECLARE missing text;
BEGIN
  SELECT string_agg(c.id || ' ' || c.short_name || ' (' || coalesce(c.institution, '?') || ')', ', ')
  INTO missing
  FROM "student_clubs" c
  WHERE NOT EXISTS (SELECT 1 FROM "mtm_student_clubs__simges_units" m WHERE m.student_club_id = c.id);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'student clubs with no school: %', missing;
  END IF;
END $$;

COMMIT;
