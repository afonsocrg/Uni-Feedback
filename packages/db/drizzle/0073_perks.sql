-- Perks: partner promotions students unlock with their points.
--
-- A student UNLOCKS a promotion (enough perk points), CLAIMS it (gets the code: the main metric)
-- and the partner REDEEMS it (confirms a use). Those three verbs name everything here.
--
-- Everything lives in its own Postgres schema, `perks`, like `sources`. Points stay in
-- `public.point_registry`: perk points and levels are derived from it, never stored.
--
-- `code_source` says whose code a student gets:
--   ours           a random 6-character code in `claims.code`, redeemed at the partner through
--                  `/vantagens/validar` (one `redemptions` row per use, up to `uses_per_student`)
--   partner_pool   one of the partner's single-use codes (`partner_codes`), taken at claim time
--   partner_shared one code (`shared_code`) or image (`shared_image_key`, private storage) for all
-- The cap (`max_claims`) counts claims whatever the source.
--
-- What SQL can't say (a claim's code iff the promotion's source is `ours`, levels' points increasing
-- with rank, a promotion limited to locations that has none) is enforced by the services and
-- checked by the perks checks (C4).
--
-- Spec: workspace `prds/perks/data_model.md`. Additive: the app works with empty tables.
-- Re-runnable, in one transaction (apply with psql -v ON_ERROR_STOP=1).

BEGIN;

CREATE SCHEMA IF NOT EXISTS "perks";

DO $$ BEGIN
  CREATE TYPE "perks"."promotion_status" AS ENUM ('draft', 'active', 'paused');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "perks"."code_source" AS ENUM ('ours', 'partner_shared', 'partner_pool');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "perks"."partners" (
  "id" serial PRIMARY KEY,
  "slug" text NOT NULL,
  "name" text NOT NULL,
  -- CDN key of the square logo (perks/<slug>/logo.png), like faculties.logo
  "logo" text NOT NULL,
  "website" text,
  -- temporary: one email per redemption, until partner notifications are designed
  "notify_email" text,
  -- the lead in the workspace's monetization/perks/leads.csv ('B007')
  "lead_id" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "partners_slug_unique" UNIQUE ("slug")
);

CREATE TABLE IF NOT EXISTS "perks"."partner_locations" (
  "id" serial PRIMARY KEY,
  "partner_id" integer NOT NULL REFERENCES "perks"."partners"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "address" text NOT NULL,
  "latitude" numeric(9, 6) NOT NULL,
  "longitude" numeric(9, 6) NOT NULL,
  -- hours, booking contact
  "notes" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "partner_locations_partner_id_idx" ON "perks"."partner_locations" ("partner_id");

-- Who can redeem for a partner: one row per link handed out (a store, a person). The secret is in
-- the link's fragment and shown once; only its hash is stored.
CREATE TABLE IF NOT EXISTS "perks"."redeemers" (
  "id" serial PRIMARY KEY,
  "partner_id" integer NOT NULL REFERENCES "perks"."partners"("id"),
  "secret_hash" text NOT NULL,
  -- shown in "already used (...)" answers: 'Loja Parque das Nações'
  "label" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "revoked_at" timestamp with time zone,
  CONSTRAINT "redeemers_secret_hash_unique" UNIQUE ("secret_hash")
);
CREATE INDEX IF NOT EXISTS "redeemers_partner_id_idx" ON "perks"."redeemers" ("partner_id");

CREATE TABLE IF NOT EXISTS "perks"."categories" (
  "id" serial PRIMARY KEY,
  "slug" text NOT NULL,
  "name_pt" text NOT NULL,
  "name_en" text NOT NULL,
  -- a lucide-react icon name
  "icon" text NOT NULL,
  "sort_order" integer NOT NULL DEFAULT 0,
  CONSTRAINT "categories_slug_unique" UNIQUE ("slug")
);

-- Students only ever see a level as its points, never as "Nível".
CREATE TABLE IF NOT EXISTS "perks"."levels" (
  "id" serial PRIMARY KEY,
  "rank" integer NOT NULL,
  -- internal only ('Nível 1')
  "name" text NOT NULL,
  "min_points" integer NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "levels_rank_unique" UNIQUE ("rank"),
  CONSTRAINT "levels_rank_check" CHECK ("rank" >= 1),
  CONSTRAINT "levels_min_points_check" CHECK ("min_points" >= 0)
);

CREATE TABLE IF NOT EXISTS "perks"."promotions" (
  "id" serial PRIMARY KEY,
  "partner_id" integer NOT NULL REFERENCES "perks"."partners"("id"),
  "level_id" integer NOT NULL REFERENCES "perks"."levels"("id"),
  "status" "perks"."promotion_status" NOT NULL DEFAULT 'draft',
  -- what students read
  "title" text NOT NULL,
  -- '-25%', '3 €', 'Grátis', '4 aulas'
  "badge" text NOT NULL,
  -- markdown, Portuguese only for now
  "rules" text NOT NULL,
  -- one line on the code card
  "how_to_redeem" text NOT NULL,
  -- booking page, shop or wa.me link; may contain {code}
  "action_url" text,
  -- CDN key of the promotion's image (perks/<slug>/promo.jpg); falls back to the partner's logo
  "image" text,
  -- where: false = only the rows in mtm_promotions__partner_locations
  "is_at_all_locations" boolean NOT NULL DEFAULT true,
  -- no map pin when it has no locations
  "is_online" boolean NOT NULL DEFAULT false,
  -- when
  "starts_at" timestamp with time zone,
  -- NULL = no end
  "expires_at" timestamp with time zone,
  -- how many: NULL = no cap / unlimited uses
  "max_claims" integer,
  "uses_per_student" integer DEFAULT 1,
  -- whose code
  "code_source" "perks"."code_source" NOT NULL,
  "shared_code" text,
  -- PRIVATE storage key, served only to students who claimed it, never a public CDN URL
  "shared_image_key" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "promotions_max_claims_check" CHECK ("max_claims" IS NULL OR "max_claims" >= 1),
  CONSTRAINT "promotions_uses_per_student_check"
    CHECK ("uses_per_student" IS NULL OR "uses_per_student" >= 1),
  CONSTRAINT "promotions_dates_check"
    CHECK ("starts_at" IS NULL OR "expires_at" IS NULL OR "starts_at" < "expires_at"),
  -- a shared code or image only on partner_shared, which must have one of them
  CONSTRAINT "promotions_shared_check" CHECK (
    CASE WHEN "code_source" = 'partner_shared'
      THEN "shared_code" IS NOT NULL OR "shared_image_key" IS NOT NULL
      ELSE "shared_code" IS NULL AND "shared_image_key" IS NULL
    END
  )
);
CREATE INDEX IF NOT EXISTS "promotions_partner_id_idx" ON "perks"."promotions" ("partner_id");
CREATE INDEX IF NOT EXISTS "promotions_level_id_idx" ON "perks"."promotions" ("level_id");

CREATE TABLE IF NOT EXISTS "perks"."mtm_promotions__partner_locations" (
  "promotion_id" integer NOT NULL REFERENCES "perks"."promotions"("id") ON DELETE CASCADE,
  "location_id" integer NOT NULL REFERENCES "perks"."partner_locations"("id") ON DELETE CASCADE,
  PRIMARY KEY ("promotion_id", "location_id")
);
CREATE INDEX IF NOT EXISTS "mtm_promotions__partner_locations_location_id_idx"
  ON "perks"."mtm_promotions__partner_locations" ("location_id");

CREATE TABLE IF NOT EXISTS "perks"."mtm_promotions__categories" (
  "promotion_id" integer NOT NULL REFERENCES "perks"."promotions"("id") ON DELETE CASCADE,
  "category_id" integer NOT NULL REFERENCES "perks"."categories"("id") ON DELETE CASCADE,
  PRIMARY KEY ("promotion_id", "category_id")
);
CREATE INDEX IF NOT EXISTS "mtm_promotions__categories_category_id_idx"
  ON "perks"."mtm_promotions__categories" ("category_id");

-- One per student per promotion, for good. Revoked by hand (farming).
CREATE TABLE IF NOT EXISTS "perks"."claims" (
  "id" serial PRIMARY KEY,
  "promotion_id" integer NOT NULL REFERENCES "perks"."promotions"("id"),
  "user_id" integer NOT NULL REFERENCES "public"."users"("id"),
  -- our 6-character code, only for code_source = ours
  "code" text,
  -- when the student got it: the main metric
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "revoked_at" timestamp with time zone,
  "revoked_reason" text,
  CONSTRAINT "claims_promotion_id_user_id_unique" UNIQUE ("promotion_id", "user_id"),
  CONSTRAINT "claims_code_unique" UNIQUE ("code"),
  CONSTRAINT "claims_code_check" CHECK ("code" IS NULL OR char_length("code") = 6)
);
CREATE INDEX IF NOT EXISTS "claims_user_id_idx" ON "perks"."claims" ("user_id");

-- partner_pool: the partner's list of single-use codes. claim_id is set when one is handed out.
CREATE TABLE IF NOT EXISTS "perks"."partner_codes" (
  "id" serial PRIMARY KEY,
  "promotion_id" integer NOT NULL REFERENCES "perks"."promotions"("id"),
  -- as the partner sent it
  "code" text NOT NULL,
  "claim_id" integer REFERENCES "perks"."claims"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "partner_codes_promotion_id_code_unique" UNIQUE ("promotion_id", "code"),
  CONSTRAINT "partner_codes_claim_id_unique" UNIQUE ("claim_id")
);
-- the free codes of a promotion, taken with FOR UPDATE SKIP LOCKED
CREATE INDEX IF NOT EXISTS "partner_codes_promotion_id_free_idx"
  ON "perks"."partner_codes" ("promotion_id", "id") WHERE "claim_id" IS NULL;

-- One per confirmed use, only for code_source = ours.
CREATE TABLE IF NOT EXISTS "perks"."redemptions" (
  "id" serial PRIMARY KEY,
  "claim_id" integer NOT NULL REFERENCES "perks"."claims"("id"),
  -- who redeemed it (the store or person)
  "redeemer_id" integer NOT NULL REFERENCES "perks"."redeemers"("id"),
  -- when it was confirmed
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "redemptions_claim_id_idx" ON "perks"."redemptions" ("claim_id");
CREATE INDEX IF NOT EXISTS "redemptions_redeemer_id_idx" ON "perks"."redemptions" ("redeemer_id");

-- Perk points sum a student's points over a date window.
CREATE INDEX IF NOT EXISTS "point_registry_user_id_created_at_idx"
  ON "public"."point_registry" ("user_id", "created_at");

COMMIT;
