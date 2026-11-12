-- Additive. Mid-thread memory: the chat replays only the last ~40 messages of
-- a thread, so everything older was invisible to the coach while the thread
-- was still live. running_summary holds notes on that older part;
-- summarized_through_message_id marks how far they reach (and is the
-- compare-and-swap key for concurrent folds). Both null = nothing folded yet.
ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "running_summary" TEXT;
ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "summarized_through_message_id" UUID;
