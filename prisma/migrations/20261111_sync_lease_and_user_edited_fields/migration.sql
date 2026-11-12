-- Additive.
-- strava_sync_claimed_at: a real lease for the incremental sync, so
-- strava_last_sync_at can go back to being only the cursor ("everything up
-- to here is stored") instead of doubling as the lock.
-- user_edited_fields: names of activity columns the athlete corrected by
-- hand; the Strava upsert leaves those alone on re-import.
ALTER TABLE "user_profiles" ADD COLUMN IF NOT EXISTS "strava_sync_claimed_at" TIMESTAMP(3);
ALTER TABLE "activities" ADD COLUMN IF NOT EXISTS "user_edited_fields" TEXT[] DEFAULT ARRAY[]::TEXT[];
