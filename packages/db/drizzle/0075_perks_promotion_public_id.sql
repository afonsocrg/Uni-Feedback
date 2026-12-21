-- A promotion's address: /vantagens/stat/3fa9c21b instead of /vantagens/stat/9 (Afonso,
-- 2026-12-21). `id` stays the key for joins and admin scripts, like `chats.public_id` (0040):
-- an addressing concern, not an identity one. 8 random hex characters: short in a shared link, and
-- the unique index refuses the (unlikely) repeat. Existing rows each get their own. Re-runnable.

ALTER TABLE perks.promotions ADD COLUMN IF NOT EXISTS public_id text NOT NULL
  DEFAULT left(gen_random_uuid()::text, 8);

CREATE UNIQUE INDEX IF NOT EXISTS promotions_public_id_idx ON perks.promotions (public_id);
