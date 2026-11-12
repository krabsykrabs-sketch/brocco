import { NextRequest, NextResponse, after } from "next/server";
import { prisma } from "@/lib/db";
import {
  getValidToken,
  fetchStravaActivity,
  storeStravaActivity,
  recordSyncOutcome,
  StravaHttpError,
  isStravaAuthRevoked,
} from "@/lib/strava";
import { isEligibleForAnalysis, analyzeActivity } from "@/lib/activity-analysis";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { rateLimit } from "@/lib/rate-limit";
import { serverTranslator } from "@/lib/i18n-server";
import { resolveLang } from "@/lib/i18n";

/**
 * GET: Strava webhook verification (subscription creation).
 * Strava sends hub.mode, hub.verify_token, hub.challenge.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const verifyToken = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && verifyToken === process.env.STRAVA_WEBHOOK_VERIFY_TOKEN) {
    return NextResponse.json({ "hub.challenge": challenge });
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

interface StravaWebhookEvent {
  object_type?: string;
  object_id?: number | string;
  aspect_type?: string;
  owner_id?: number | string;
  subscription_id?: number | string;
  updates?: Record<string, unknown>;
}

type MatchedProfile = { userId: string; timezone: string; language: string | null };

/**
 * POST: Strava webhook event.
 * Receives activity create/update/delete events and athlete deauthorizations.
 *
 * Strava expects a 200 within two seconds and retries otherwise, so the
 * handler only authenticates and rate-limits, then answers; the actual work
 * (token refresh, Strava fetches, database writes) runs in after().
 */
export async function POST(request: NextRequest) {
  try {
    const event = (await request.json()) as StravaWebhookEvent;

    // Authenticity. Strava signs nothing, but every event carries the
    // subscription id it was created under, and that id is a secret only
    // Strava and our registration script know. Enforced whenever the id is
    // configured; a missing env var logs loudly (see lib/env.ts) rather than
    // silently rejecting. It is not the only line of defence any more:
    // nothing destructive below acts on the event's word alone — deletes and
    // deauthorizations are confirmed with Strava first.
    const expectedSub = process.env.STRAVA_WEBHOOK_SUBSCRIPTION_ID;
    if (expectedSub && String(event.subscription_id) !== expectedSub) {
      console.warn(`[webhook] rejected event with subscription_id=${event.subscription_id}`);
      return NextResponse.json({ ok: true }); // still 200: never invite retries
    }
    // Even a legitimate subscription can't be allowed to hammer one athlete.
    if (!rateLimit(`webhook:${event.owner_id}`, 60, 60 * 1000)) {
      return NextResponse.json({ ok: true });
    }

    console.log(`[webhook] Received: object_type=${event.object_type}, aspect_type=${event.aspect_type}, owner_id=${event.owner_id}, object_id=${event.object_id}`);

    after(() =>
      processEvent(event).catch((err) => console.error("[webhook] Error processing event:", err))
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[webhook] Error processing event:", err);
    return NextResponse.json({ ok: true }); // Always return 200 to Strava
  }
}

async function processEvent(event: StravaWebhookEvent): Promise<void> {
  if (event.owner_id == null) return;
  const athleteId = String(event.owner_id);

  if (event.object_type !== "activity" && event.object_type !== "athlete") {
    console.log(`[webhook] Ignoring event of type: ${event.object_type}`);
    return;
  }

  // Every account connected to this athlete. The schema allows two Brocco
  // accounts to share one Strava athlete (activities are unique per
  // user+stravaId for exactly that reason); findFirst used to serve one of
  // them and silently starve the other.
  const profiles: MatchedProfile[] = await prisma.userProfile.findMany({
    where: { stravaAthleteId: athleteId },
    select: { userId: true, timezone: true, language: true },
  });

  if (profiles.length === 0) {
    console.warn(`[webhook] No user found for athlete_id=${athleteId}. Check that stravaAthleteId is stored in userProfile.`);
    return;
  }

  if (event.object_type === "athlete") {
    // The only athlete event Strava sends is the deauthorization.
    if (event.aspect_type === "update" && String(event.updates?.authorized) === "false") {
      for (const profile of profiles) {
        await handleDeauthorization(profile.userId, athleteId).catch((err) =>
          console.error(`[webhook] Deauthorization handling failed for user ${profile.userId}:`, err)
        );
      }
    } else {
      console.log(`[webhook] Ignoring athlete event: aspect=${event.aspect_type}`);
    }
    return;
  }

  if (event.object_id == null) return;
  const activityId = String(event.object_id);
  const aspectType = event.aspect_type; // create, update, delete

  for (const profile of profiles) {
    const userId = profile.userId;
    console.log(`[webhook] Matched athlete_id=${athleteId} to user_id=${userId}, aspect=${aspectType}, activity_id=${activityId}`);
    try {
      if (aspectType === "delete") {
        await handleActivityDelete(userId, activityId);
      } else {
        await handleActivityUpsert(profile, activityId);
      }
    } catch (err) {
      // One account's failure must not cost the other its event.
      console.error(`[webhook] Unhandled error for user ${userId}, activity ${activityId}:`, err);
    }
  }
}

/**
 * The athlete deleted the activity on Strava — remove our copy, but only
 * once Strava itself confirms it is gone.
 *
 * The event alone is not proof: it is unsigned, and the subscription-id
 * check is skipped when the env var is unset, so a forged POST naming a
 * public athlete id and an activity id could otherwise erase history. We ask
 * Strava for the activity with the owner's own token and delete only on a
 * 404. Anything else — it still exists, Strava is down, we are rate-limited,
 * the connection is broken — leaves the row alone; a missed delete is a
 * stale row the user can remove by hand, a wrong delete is lost data.
 *
 * No tombstone is written. Tombstones exist to stop an activity the user
 * removed from Brocco from being re-imported while Strava still has it;
 * one that is gone from Strava cannot come back through any import path.
 * Weekly-goal credits go with the row (ON DELETE CASCADE), exactly as they
 * do for a delete from the activity page.
 */
async function handleActivityDelete(userId: string, activityId: string): Promise<void> {
  const local = await prisma.activity.findUnique({
    where: { userId_stravaId: { userId, stravaId: activityId } },
    select: { id: true },
  });
  if (!local) {
    console.log(`[webhook] Delete for strava_id=${activityId}: nothing stored for user ${userId}`);
    return;
  }

  let confirmedGone = false;
  try {
    const token = await getValidToken(userId);
    await fetchStravaActivity(token, activityId);
    console.warn(`[webhook] Delete event for strava_id=${activityId} but Strava still serves it — ignored (forged or stale event)`);
  } catch (err) {
    if (err instanceof StravaHttpError && err.status === 404) {
      confirmedGone = true;
    } else {
      console.warn(
        `[webhook] Could not confirm deletion of strava_id=${activityId} for user ${userId} — keeping the activity:`,
        err instanceof Error ? err.message : err
      );
    }
  }
  if (!confirmedGone) return;

  const deleted = await prisma.activity.deleteMany({
    where: { stravaId: activityId, userId },
  });
  console.log(`[webhook] Deleted ${deleted.count} activity records for strava_id=${activityId}`);
}

/** create/update: fetch the full activity and store it. */
async function handleActivityUpsert(profile: MatchedProfile, activityId: string): Promise<void> {
  const userId = profile.userId;
  try {
    const token = await getValidToken(userId);
    const stravaActivity = await fetchStravaActivity(token, activityId);
    const stored = await storeStravaActivity(userId, stravaActivity, profile.timezone);
    if (!stored) {
      console.log(`[webhook] Skipped tombstoned activity: strava_id=${activityId}`);
      return;
    }
    console.log(`[webhook] Stored activity: strava_id=${activityId}, db_id=${stored.id}, type=${stored.activityType}`);

    if (isEligibleForAnalysis(stored)) {
      analyzeActivity(userId, stored.id).catch((err) =>
        console.error(`[webhook] Failed to analyze activity ${stored.id}:`, err)
      );
    }
  } catch (err) {
    console.error(`[webhook] Failed to process activity ${activityId} for user ${userId}:`, err);
    // Surface it: a dead refresh token used to fail here silently and the
    // Settings reconnect banner never appeared.
    const t = serverTranslator(resolveLang(profile.language));
    await recordSyncOutcome(
      userId,
      t("api.strava.webhookSyncFailed", { reason: err instanceof Error ? err.message : t("api.strava.unknownError") })
    );
  }
}

/**
 * The athlete revoked Brocco's access from Strava's side ("My Apps"). Clear
 * the connection exactly as POST /api/strava/disconnect does — imported
 * activities stay, they are the user's training history.
 *
 * Like deletes, confirmed first: a forged event must not be able to unlink
 * anyone. Revocation kills the tokens, so we unlink only if Strava now
 * rejects them (refresh answers 400/401, or /athlete answers 401). If the
 * tokens still work, or Strava cannot be reached, nothing changes — and a
 * genuinely revoked connection is caught by the next sync anyway, which
 * raises the reconnect banner.
 */
async function handleDeauthorization(userId: string, athleteId: string): Promise<void> {
  let revoked = false;
  try {
    const token = await getValidToken(userId);
    const res = await fetchWithTimeout("https://www.strava.com/api/v3/athlete", {
      headers: { Authorization: `Bearer ${token}` },
    });
    revoked = res.status === 401;
    if (!revoked) {
      console.warn(`[webhook] Deauthorization event for athlete_id=${athleteId} but the token still works (${res.status}) — ignored`);
    }
  } catch (err) {
    if (isStravaAuthRevoked(err)) {
      revoked = true;
    } else {
      console.warn(
        `[webhook] Could not confirm deauthorization for user ${userId} — connection left as is:`,
        err instanceof Error ? err.message : err
      );
    }
  }
  if (!revoked) return;

  // Scoped to the athlete id the event named, so a user who has since
  // connected a different Strava account is not unlinked by a late event.
  const cleared = await prisma.userProfile.updateMany({
    where: { userId, stravaAthleteId: athleteId },
    data: {
      stravaAccessToken: null,
      stravaRefreshToken: null,
      stravaAthleteId: null,
      stravaTokenExpiresAt: null,
      stravaLastSyncError: null,
      stravaNeedsReconnect: false,
      stravaSyncClaimedAt: null,
    },
  });
  console.log(`[webhook] Athlete ${athleteId} deauthorized — disconnected ${cleared.count} profile(s) for user ${userId}`);
}
