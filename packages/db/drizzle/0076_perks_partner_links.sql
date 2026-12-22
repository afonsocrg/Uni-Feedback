-- A partner's profiles (Instagram, Facebook, LinkedIn...), shown as icons on its promotion pages.
-- One row per network, with the same kinds as entity_links (0060). The website stays in
-- perks.partners.website. Full https URLs only: a bare handle would become a broken link.
--
-- To add or change one:
--   INSERT INTO perks.partner_links (partner_id, kind, url)
--   SELECT id, 'instagram', 'https://www.instagram.com/<handle>/' FROM perks.partners WHERE slug = '<slug>'
--   ON CONFLICT (partner_id, kind) DO UPDATE SET url = excluded.url, updated_at = now();
--
-- Additive and re-runnable: apply before the code that reads it deploys.

CREATE TABLE IF NOT EXISTS "perks"."partner_links" (
  "partner_id" integer NOT NULL REFERENCES "perks"."partners"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "url" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "partner_links_pk" PRIMARY KEY ("partner_id", "kind"),
  CONSTRAINT "partner_links_valid_kind"
    CHECK ("kind" IN ('linkedin', 'x', 'tiktok', 'instagram', 'facebook', 'youtube')),
  CONSTRAINT "partner_links_valid_url" CHECK ("url" LIKE 'https://%')
);
