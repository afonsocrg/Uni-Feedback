-- Plan version facets: what a version is, as one value per choice the student makes (a ramo, a
-- minor). A plan whose structure depends on two choices has one version per combination that
-- exists ("Ramo de Aplicações Fundamentais com Minor em Física"), and the facets let the page
-- pick it in one row per choice (Ramo, then Minor) instead of a flat list of every combination.
-- Domain model: docs/data-model/curricular_plan.md in the workspace repo ("Versions and facets").
--
--   axis_position   the choice's row in the picker (0 first)
--   axis, axis_en   the choice's name ("Ramo", "Minor")
--   value, value_en the version's value on it; NULL = none on this axis (no minor)
--   none_label(_en) what NULL reads as ("Sem minor"), the same on every row of the axis
--
-- Versions with no facet rows (Nova SBE's Versão A/B, FDUL's turmas) are one unnamed axis, as
-- before. Within a plan, a version with facets has one row per axis, and no two versions share
-- the same values (checked by the loader's validator, not here).
--
-- Re-runnable.

CREATE TABLE IF NOT EXISTS "degree_plan_version_facets" (
  "version_id" integer NOT NULL REFERENCES "degree_plan_versions"("id") ON DELETE CASCADE,
  "axis_position" integer NOT NULL,
  "axis" text NOT NULL,
  "axis_en" text,
  "value" text,
  "value_en" text,
  "none_label" text,
  "none_label_en" text,
  CONSTRAINT "degree_plan_version_facets_pk" PRIMARY KEY ("version_id", "axis_position"),
  CONSTRAINT "degree_plan_version_facets_position" CHECK ("axis_position" >= 0)
);
