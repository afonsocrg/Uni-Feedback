-- Trigram indexes for the English names of courses and degrees.
--
-- Why: the AI chat searched only `courses.name` (Portuguese) and the acronym.
-- Nova SBE and many masters are taught in English, so students name courses in
-- English. On production a student asked for "Economics of Health and Health
-- Care", the exact `name_en` of Nova SBE's "Economia da Saúde", and the chat said
-- no such course exists. Search now matches `name_en` too, with the same
-- `immutable_unaccent(...) ILIKE` and `similarity()` passes as `name`.
--
-- These mirror the `name` indexes of migration 0039, so the new conditions stay
-- index-assisted. Queries must say `immutable_unaccent(name_en)`, not
-- `unaccent(name_en)`, or the index is not used (see 0039).
--
-- Re-runnable.

CREATE INDEX IF NOT EXISTS "courses_name_en_trgm_idx"
  ON "courses" USING gin ("immutable_unaccent"("name_en") gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "degrees_name_en_trgm_idx"
  ON "degrees" USING gin ("immutable_unaccent"("name_en") gin_trgm_ops);
