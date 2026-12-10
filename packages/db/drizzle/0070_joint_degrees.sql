-- Joint degrees: a degree taught by several schools (one SIMGES registration "em associação").
--
-- `simges_units` is the national registry of teaching units (SIMGES organic units, and the
-- institutions with no unit split), loaded from the registry, not by hand: a school we don't cover
-- is a row here and nothing else (no faculty, slug, logo or page). `simges_units.faculty_id` says
-- which of our faculties a registry unit is: several units can be one faculty (IST is Alameda and
-- Taguspark in the registry).
--
-- `mtm_degrees__partner_units` lists a degree's PARTNER schools. The primary school stays
-- `degrees.faculty_id`: it owns the degree (canonical URL, admin, Ingresso and fees scope), and
-- loaders that create degrees don't have to write a second row that could drift from it. A partner
-- with a faculty on the site (`simges_units.faculty_id`) shows the degree under that faculty too; a
-- partner with none is shown by name with a link out. A unit that stands for several of our faculties
-- (ISCTE's `ies/112`: one registry unit, four of our schools) has no `faculty_id`; its partner rows say
-- which school teaches the degree (`mtm_degrees__partner_units.faculty_id`), set by hand.
-- Spec: workspace `prds/joint_degrees.md`.
--
-- `faculty_degrees` is every (faculty, degree) pair where the faculty teaches the degree: the primary,
-- and each partner on the site. Reads that list or count a faculty's degrees join through it.
--
-- Additive: no existing table changes, and the app works with empty tables. Re-runnable, in one transaction
-- (apply with psql -v ON_ERROR_STOP=1).

BEGIN;

CREATE TABLE IF NOT EXISTS "simges_units" (
  "id" serial PRIMARY KEY,
  -- `uo/<id>` (organic unit, SIMGES detalhes_uo) or `ies/<id>` (institution, detalhes_ies)
  "simges_key" text NOT NULL,
  "name" text NOT NULL,
  -- the institution a unit belongs to ("Universidade de Lisboa"); for an `ies` row, its own name
  "university_name" text,
  -- the school's website as the registry has it; may be NULL or dated
  "url" text,
  -- the registry page, always present: the link of last resort
  "source_url" text NOT NULL,
  -- our faculty, when the unit is one we cover; NULL for every school we don't
  "faculty_id" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "simges_units_simges_key_format" CHECK ("simges_key" ~ '^(uo|ies)/[0-9]+$')
);
CREATE UNIQUE INDEX IF NOT EXISTS "simges_units_simges_key_idx" ON "simges_units" ("simges_key");

DO $$ BEGIN
  ALTER TABLE "simges_units" ADD CONSTRAINT "simges_units_faculty_id_faculties_id_fk"
    FOREIGN KEY ("faculty_id") REFERENCES "faculties"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "simges_units_faculty_id_idx" ON "simges_units" ("faculty_id");
-- Both end up in a public href: http(s) only (a scraped `javascript:` or a bare host must not)
DO $$ BEGIN
  ALTER TABLE "simges_units" ADD CONSTRAINT "simges_units_url_format"
    CHECK ("url" IS NULL OR "url" ~* '^https?://');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "simges_units" ADD CONSTRAINT "simges_units_source_url_format"
    CHECK ("source_url" ~* '^https://');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DROP TRIGGER IF EXISTS update_simges_units_updated_at ON "simges_units";
CREATE TRIGGER update_simges_units_updated_at BEFORE UPDATE ON "simges_units"
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS "mtm_degrees__partner_units" (
  "degree_id" integer NOT NULL,
  "simges_unit_id" integer NOT NULL,
  -- Which of our faculties this partner is, when the unit stands for several (ISCTE's `ies/112`): set
  -- by hand, NULL otherwise (the unit's own `simges_units.faculty_id` says it)
  "faculty_id" integer,
  -- `simges`: from the registration's teaching units; `manual`: added by hand (say why in the commit or session notes)
  "source" text NOT NULL DEFAULT 'simges',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "mtm_degrees__partner_units_pk" PRIMARY KEY ("degree_id", "simges_unit_id"),
  CONSTRAINT "mtm_degrees__partner_units_source_check" CHECK ("source" IN ('simges', 'manual'))
);
DO $$ BEGIN
  ALTER TABLE "mtm_degrees__partner_units" ADD CONSTRAINT "mtm_degrees__partner_units_degree_id_degrees_id_fk"
    FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "mtm_degrees__partner_units" ADD CONSTRAINT "mtm_degrees__partner_units_simges_unit_id_simges_units_id_fk"
    FOREIGN KEY ("simges_unit_id") REFERENCES "simges_units"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "mtm_degrees__partner_units" ADD CONSTRAINT "mtm_degrees__partner_units_faculty_id_faculties_id_fk"
    FOREIGN KEY ("faculty_id") REFERENCES "faculties"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- "which degrees does this school partner on" (a faculty's hub)
CREATE INDEX IF NOT EXISTS "mtm_degrees__partner_units_simges_unit_id_idx"
  ON "mtm_degrees__partner_units" ("simges_unit_id");

-- Every (faculty, degree) pair a faculty teaches. A later migration that changes the type of, or
-- drops, a column it reads (degrees.id/faculty_id, the partner and unit columns) must drop
-- and recreate this view. A partner row on the primary's own units adds
-- nothing (excluded), and a faculty that is a partner through several units appears once.
-- A partner's faculty is the row's own `faculty_id` (a unit standing for several), else the unit's.
CREATE OR REPLACE VIEW "faculty_degrees" AS
  SELECT d.faculty_id, d.id AS degree_id, true AS is_primary
  FROM "degrees" d
  WHERE d.faculty_id IS NOT NULL
  UNION ALL
  SELECT DISTINCT coalesce(m.faculty_id, i.faculty_id) AS faculty_id, m.degree_id, false AS is_primary
  FROM "mtm_degrees__partner_units" m
  JOIN "simges_units" i ON i.id = m.simges_unit_id
  JOIN "degrees" d ON d.id = m.degree_id
  WHERE coalesce(m.faculty_id, i.faculty_id) IS NOT NULL
    AND coalesce(m.faculty_id, i.faculty_id) <> d.faculty_id;

COMMIT;
