-- Sessions: separate the access token's expiry from the session's lifetime.
-- `expires_at` held both, and every refresh set it to now + 15 minutes, so a 30/60-day session
-- shrank to 15 minutes after its first refresh, and logging in on another device deleted any
-- session idle for longer than that. `access_expires_at` now holds the access token's expiry;
-- `expires_at` is the session lifetime again (sliding, pushed out on every refresh).
-- `previous_refresh_token_hash` / `refresh_rotated_at` let the token a refresh just rotated away
-- keep working for a short grace window, so concurrent refreshes don't log the user out.
--
-- Re-runnable.

ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "access_expires_at" timestamp with time zone;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "previous_refresh_token_hash" text;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "refresh_rotated_at" timestamp with time zone;

-- Backfill: the current access token keeps its current expiry, and sessions cut short by the
-- old refresh get their role's full lifetime back, counted from the session's creation.
UPDATE "sessions" s
SET
  "access_expires_at" = COALESCE(s."access_expires_at", s."expires_at"),
  "expires_at" = GREATEST(
    s."expires_at",
    COALESCE(s."created_at", now())
      + CASE WHEN u."role" = 'student' THEN interval '60 days' ELSE interval '30 days' END
  )
FROM "users" u
WHERE u."id" = s."user_id" AND s."access_expires_at" IS NULL;

-- The default only covers the window between running this and deploying the API: the API that is
-- still live inserts sessions without this column. The new API always sets it.
ALTER TABLE "sessions" ALTER COLUMN "access_expires_at" SET DEFAULT (now() + interval '15 minutes');
ALTER TABLE "sessions" ALTER COLUMN "access_expires_at" SET NOT NULL;
