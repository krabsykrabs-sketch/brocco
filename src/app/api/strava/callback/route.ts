import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import {
  exchangeStravaCode,
  encryptToken,
  backfillActivities,
  recordSyncOutcome,
  claimStravaSync,
  releaseStravaSync,
} from "@/lib/strava";
import { userTranslator } from "@/lib/i18n-server";
import { analyzeEligibleActivities } from "@/lib/activity-analysis";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session.userId) {
    return NextResponse.redirect(new URL("/login", process.env.BASE_URL));
  }

  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  // Re-validate on the way out too (defense in depth — the cookie is
  // httpOnly but the value originated from a query parameter).
  const rawReturnTo = request.cookies.get("strava_return_to")?.value || "/settings";
  const returnTo = rawReturnTo.startsWith("/") && !rawReturnTo.startsWith("//") ? rawReturnTo : "/settings";

  if (error) {
    const response = NextResponse.redirect(new URL(`${returnTo}?strava=denied`, process.env.BASE_URL));
    response.cookies.delete("strava_return_to");
    return response;
  }

  // Verify OAuth state against the cookie set during auth initiation
  const savedState = request.cookies.get("strava_oauth_state")?.value;
  if (!code || !state || !savedState || state !== savedState) {
    console.error("Strava OAuth state mismatch", { state, savedState: savedState ? "[present]" : "[missing]" });
    const response = NextResponse.redirect(new URL(`${returnTo}?strava=error`, process.env.BASE_URL));
    response.cookies.delete("strava_return_to");
    return response;
  }

  try {
    const tokenData = await exchangeStravaCode(code);

    const userId = session.userId;
    await prisma.userProfile.update({
      where: { userId },
      data: {
        stravaAccessToken: encryptToken(tokenData.access_token),
        stravaRefreshToken: encryptToken(tokenData.refresh_token),
        stravaAthleteId: String(tokenData.athlete.id),
        stravaTokenExpiresAt: new Date(tokenData.expires_at * 1000),
        // A successful OAuth round-trip IS the reconnect. These used to stay
        // set, so the "reconnect Strava" banner survived the very reconnect
        // it asked for until some later sync happened to succeed.
        stravaNeedsReconnect: false,
        stravaLastSyncError: null,
      },
    });

    // Always trigger backfill after Strava connect — in the background, the
    // redirect does not wait for it. Its outcome is recorded so Settings
    // shows whether history actually arrived instead of only "connected".
    const backfillStartedAt = new Date();
    (async () => {
      // Hold the sync lease so a chat message sent meanwhile doesn't start a
      // second pass over the same activities. Best-effort: the backfill runs
      // either way.
      const claimed = await claimStravaSync(userId).catch(() => false);
      try {
        const { newCount, newActivities, storeErrors } = await backfillActivities(userId);
        console.log(`Backfill complete for user ${userId}: ${newCount} new activities, ${storeErrors} store errors`);
        await analyzeEligibleActivities(userId, newActivities);
        if (storeErrors > 0) {
          const t = await userTranslator(userId);
          await recordSyncOutcome(
            userId,
            t("api.strava.autoSyncFailed", { reason: `${storeErrors} activities could not be saved` })
          );
        } else {
          await recordSyncOutcome(userId, null);
          // Six months are now stored: move the cursor so the next
          // incremental sync starts here rather than re-reading 30 days.
          await prisma.userProfile
            .update({ where: { userId }, data: { stravaLastSyncAt: backfillStartedAt } })
            .catch(() => {});
        }
      } catch (err) {
        console.error(`Backfill error for user ${userId}:`, err);
        const t = await userTranslator(userId);
        await recordSyncOutcome(
          userId,
          t("api.strava.autoSyncFailed", { reason: err instanceof Error ? err.message : t("api.strava.unknownError") })
        );
      } finally {
        if (claimed) await releaseStravaSync(userId);
      }
    })().catch((err) => console.error(`Backfill bookkeeping error for user ${userId}:`, err));

    // Clear cookies and redirect
    const response = NextResponse.redirect(new URL(`${returnTo}?strava=connected`, process.env.BASE_URL));
    response.cookies.delete("strava_oauth_state");
    response.cookies.delete("strava_return_to");
    return response;
  } catch (err) {
    console.error("Strava callback error:", err);
    const response = NextResponse.redirect(new URL(`${returnTo}?strava=error`, process.env.BASE_URL));
    response.cookies.delete("strava_oauth_state");
    response.cookies.delete("strava_return_to");
    return response;
  }
}
