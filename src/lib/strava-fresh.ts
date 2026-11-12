import { prisma } from "@/lib/db";
import { syncRecentActivities, recordSyncOutcome, claimStravaSync, releaseStravaSync } from "@/lib/strava";
import { analyzeEligibleActivities } from "@/lib/activity-analysis";
import { userTranslator } from "@/lib/i18n-server";

// How stale the last sync may be before a chat interaction triggers a new
// incremental sync. 15 minutes keeps API usage trivial (max ~4 calls/hour
// per active user, against a 100 req/15min limit) while guaranteeing the
// coach never talks over hours-old data.
const FRESH_WINDOW_MS = 15 * 60 * 1000;

// How long a chat answer may wait for Strava. The sync itself is not
// cancelled when this runs out — it finishes in the background under its
// lease and the NEXT message sees the data — the answer just stops waiting.
const WAIT_BUDGET_MS = 5 * 1000;

/**
 * Make sure the local activities table reflects Strava before the coach
 * builds context. Cheap no-op when synced within the last 15 minutes or
 * Strava isn't connected. Never throws — chat must work even if Strava is
 * down; the webhook and daily auto-sync remain the backstops. Never waits
 * longer than WAIT_BUDGET_MS either: a slow Strava used to hold every chat
 * answer for as long as the socket stayed open.
 *
 * Lives in its own module (not strava.ts) because it needs
 * analyzeEligibleActivities, and activity-analysis already imports strava.
 */
export async function ensureFreshStravaData(userId: string): Promise<{ newCount: number }> {
  try {
    const profile = await prisma.userProfile.findUnique({
      where: { userId },
      select: { stravaAccessToken: true, stravaLastSyncAt: true, stravaNeedsReconnect: true },
    });
    if (!profile?.stravaAccessToken) return { newCount: 0 };
    // A dead authorization cannot sync until the user reconnects (which
    // clears the flag) — don't spend the budget finding that out again on
    // every message.
    if (profile.stravaNeedsReconnect) return { newCount: 0 };
    if (
      profile.stravaLastSyncAt &&
      Date.now() - profile.stravaLastSyncAt.getTime() < FRESH_WINDOW_MS
    ) {
      return { newCount: 0 };
    }

    // Lease claim (shared with /api/strava/auto-sync): a concurrent chat
    // request or auto-sync doesn't double-fetch. The cursor itself is not
    // touched until the pass has stored everything.
    if (!(await claimStravaSync(userId))) return { newCount: 0 };

    const work = syncUnderClaim(userId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const budget = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), WAIT_BUDGET_MS);
    });
    const result = await Promise.race([work, budget]);
    if (timer) clearTimeout(timer);
    if (result === null) {
      console.warn(`[strava-fresh] sync exceeded ${WAIT_BUDGET_MS}ms — answering with what is stored`);
      return { newCount: 0 };
    }
    return result;
  } catch (err) {
    console.error("[strava-fresh] unexpected error:", err);
    return { newCount: 0 };
  }
}

/** The sync pass itself. Holds the claim; never rejects (it may outlive its caller). */
async function syncUnderClaim(userId: string): Promise<{ newCount: number }> {
  try {
    const { newCount, newActivities, storeErrors } = await syncRecentActivities(userId);
    await analyzeEligibleActivities(userId, newActivities);
    if (storeErrors > 0) {
      const t = await userTranslator(userId);
      await recordSyncOutcome(
        userId,
        t("api.strava.autoSyncFailed", { reason: `${storeErrors} activities could not be saved` })
      );
      // Claim deliberately NOT released: the cursor did not advance, so the
      // very next message would retry the same failing pass. Letting the
      // lease run out spaces the retries to one per lease period.
      return { newCount };
    }
    await recordSyncOutcome(userId, null);
    await releaseStravaSync(userId);
    return { newCount };
  } catch (err) {
    console.error("[strava-fresh] sync failed:", err);
    try {
      const t = await userTranslator(userId);
      await recordSyncOutcome(
        userId,
        t("api.strava.autoSyncFailed", { reason: err instanceof Error ? err.message : t("api.strava.unknownError") })
      );
    } catch {
      // reporting is best-effort
    }
    // Release the claim so the next interaction can retry immediately
    await releaseStravaSync(userId);
    return { newCount: 0 };
  }
}
