import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { syncRecentActivities, recordSyncOutcome, claimStravaSync, releaseStravaSync } from "@/lib/strava";
import { todayInTimezone, dateInTimezone } from "@/lib/schedule";
import { analyzeEligibleActivities } from "@/lib/activity-analysis";

/**
 * GET /api/strava/auto-sync — silent, once-per-local-day incremental sync.
 * Called on every app open; the server is the source of truth for the
 * once-a-day gate (client-side localStorage is just an optimization to skip
 * the round-trip, not the guard itself — covers multi-device/cleared storage).
 * Always 200s with a `skipped` reason rather than erroring, since this runs
 * unattended and shouldn't surface failures to the user.
 */
export async function GET() {
  const session = await getSession();
  if (!session.userId) {
    return NextResponse.json({ skipped: "unauthenticated" }, { status: 200 });
  }

  const profile = await prisma.userProfile.findUnique({
    where: { userId: session.userId },
    select: { stravaAccessToken: true, stravaLastSyncAt: true, timezone: true },
  });

  if (!profile?.stravaAccessToken) {
    return NextResponse.json({ skipped: "not_connected" });
  }

  const today = todayInTimezone(profile.timezone);
  if (profile.stravaLastSyncAt && dateInTimezone(profile.stravaLastSyncAt, profile.timezone) === today) {
    return NextResponse.json({ skipped: "already_synced_today", lastSyncAt: profile.stravaLastSyncAt });
  }

  // Lease claim — closes the check-then-act race where two devices opening
  // the app simultaneously both start a sync. A separate column from the
  // cursor: stravaLastSyncAt only moves once a pass has stored everything,
  // so a failed or crashed sync can no longer pass for "synced today".
  if (!(await claimStravaSync(session.userId))) {
    return NextResponse.json({ skipped: "sync_in_progress" });
  }

  try {
    const { newCount, totalChecked, newActivities, storeErrors } = await syncRecentActivities(session.userId);
    // Analysis failures are swallowed per-activity inside this call — a bad
    // streams fetch shouldn't turn a successful sync into an error response.
    await analyzeEligibleActivities(session.userId, newActivities);
    if (storeErrors > 0) {
      // Cursor stayed put, so the next app open retries. The claim is left
      // to expire rather than released, which spaces those retries out.
      await recordSyncOutcome(session.userId, `Daily sync incomplete: ${storeErrors} activities could not be saved`);
      return NextResponse.json({ ok: true, newCount, totalChecked, storeErrors });
    }
    await recordSyncOutcome(session.userId, null);
    await releaseStravaSync(session.userId);
    return NextResponse.json({ ok: true, newCount, totalChecked });
  } catch (err) {
    console.error("Auto-sync error:", err);
    await recordSyncOutcome(
      session.userId,
      `Daily sync failed: ${err instanceof Error ? err.message : "unknown error"}`
    );
    // Release the claim so a retry (next app open) isn't blocked
    await releaseStravaSync(session.userId);
    return NextResponse.json({ skipped: "error" });
  }
}
