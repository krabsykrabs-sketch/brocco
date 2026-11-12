-- Additive. What athletes couldn't follow in a guided workout: a picture they
-- flagged as unclear, or an exercise a workout named that has no figure.
CREATE TABLE IF NOT EXISTS "exercise_feedback" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "slug" VARCHAR(80),
    "count" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exercise_feedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "exercise_feedback_user_id_kind_name_key" ON "exercise_feedback"("user_id", "kind", "name");

DO $$ BEGIN
  ALTER TABLE "exercise_feedback" ADD CONSTRAINT "exercise_feedback_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
