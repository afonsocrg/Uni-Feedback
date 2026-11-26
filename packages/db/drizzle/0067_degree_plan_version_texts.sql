-- Plan version texts: what a version's route is, said once, per language. A route's rules that
-- hold across its year (FCUL MEI's "2 das 3 cadeiras nucleares da área ... no máximo 12 ECTS
-- entre ...") were repeated in every option block of every semester; the page now shows this text
-- once, under the version picker, for the version picked. Same shape as degree_plan_item_texts.
-- Domain model: docs/data-model/curricular_plan.md in the workspace repo ("Version text").
--
-- Re-runnable.

CREATE TABLE IF NOT EXISTS "degree_plan_version_texts" (
  "version_id" integer NOT NULL REFERENCES "degree_plan_versions"("id") ON DELETE CASCADE,
  "lang" text NOT NULL,
  "description" text NOT NULL,
  "translated_from" text,
  "reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "degree_plan_version_texts_pk" PRIMARY KEY ("version_id", "lang"),
  CONSTRAINT "degree_plan_version_texts_lang" CHECK ("lang" IN ('pt', 'en')),
  CONSTRAINT "degree_plan_version_texts_translated_from_other_lang" CHECK ("translated_from" IS NULL OR "translated_from" <> "lang")
);
