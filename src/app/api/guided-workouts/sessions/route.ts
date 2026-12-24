import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { addDaysWall, parseWall, dateInTimezone, wallClockDate, wallDateString } from "@/lib/schedule";
import { MANUAL_TYPE_FOR_KIND } from "@/lib/activity-types";
import { isSameSession } from "@/lib/strava-merge";

// A session reported as started further back than this (or in the future) is
// a broken client clock, not a workout — fall back to "now". A month, because
// a workout finished offline is delivered whenever the app is next opened
// (lib/workout-log.ts) and must keep the day it happened on.
const MAX_SESSION_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Playing a plan session settles it when done within this many days of its date. */
const PLAN_SESSION_REACH_DAYS = 7;

/**
 * POST /api/guided-workouts/sessions — record a played session.
 * Completed sessions also log a manual Activity (so they count toward plan
 * matching and weekly goals), settle the planned workout they were built for,
 * and bump the saved workout's counters. Bailed sessions record history only.
 * Returns ids so the client's undo toast can remove everything again.
 *
 * Safe to repeat: the client resends until it gets an answer, so the same
 * start time is the same session and returns the row that already exists.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = session.userId;

  const body = await request.json().catch(() => ({}));
  const title = String(body.title || "Workout").slice(0, 80);
  const durationMin = Math.min(Math.max(Number(body.durationMin) || 1, 1), 300);
  const completed = body.completed !== false;
  const bailedAtExercise =
    !completed && Number.isFinite(Number(body.bailedAtExercise))
      ? Math.max(0, Math.round(Number(body.bailedAtExercise)))
      : null;
  const now = new Date();
  const startedAtMs = Number(body.startedAtMs);
  const startedAtKnown =
    Number.isFinite(startedAtMs) &&
    startedAtMs <= now.getTime() + CLOCK_SKEW_MS &&
    startedAtMs >= now.getTime() - MAX_SESSION_AGE_MS;
  const startedAt = startedAtKnown ? new Date(startedAtMs) : now;
  const finishedAtMs = Number(body.finishedAtMs);
  const finishedAt =
    startedAtKnown && Number.isFinite(finishedAtMs) && finishedAtMs >= startedAtMs && finishedAtMs <= now.getTime()
      ? new Date(finishedAtMs)
      : now;

  const profile = await prisma.userProfile.findUnique({ where: { userId }, select: { timezone: true } });
  const timezone = profile?.timezone || "Europe/Berlin";

  const result = await prisma.$transaction(async (tx) => {
    // One log at a time per user, or two retries arriving together would both
    // find nothing and both insert.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`workout-log:${userId}`}))`;
    if (startedAtKnown) {
      const seen = await tx.guidedWorkoutSession.findFirst({
        where: { userId, startedAt, completed },
        select: { id: true, activityId: true },
      });
      if (seen) return { sessionId: seen.id, activityId: seen.activityId };
    }

    // Only link a workout the user actually owns
    const workout =
      typeof body.workoutId === "string" && UUID.test(body.workoutId)
        ? await tx.guidedWorkout.findFirst({
            where: { id: body.workoutId, userId },
            select: { id: true, kind: true, plannedWorkoutId: true },
          })
        : null;

    // Manual activities hold the athlete's WALL CLOCK in both date columns
    // (the convention every day-key lookup relies on — see lib/schedule.ts).
    // This used to store the UTC instant, so an evening session in a
    // US-west timezone landed on tomorrow's date and one just after midnight
    // in Berlin on yesterday's. The day is the one the session STARTED on,
    // the same rule Strava's start_date_local follows.
    let activityId: string | null = null;
    if (completed) {
      const startWall = wallClockDate(startedAt, timezone);
      // Presets have no saved row; there the player says what it played.
      const yoga = (workout?.kind ?? body.kind) === "yoga";
      const activityType = MANUAL_TYPE_FOR_KIND[yoga ? "yoga" : "strength"];

      // A watch may have recorded the same session and Strava delivered it first.
      const dayStart = parseWall(wallDateString(startWall));
      const recorded = await tx.activity.findMany({
        where: { userId, source: "strava", startDateLocal: { gte: dayStart, lt: addDaysWall(dayStart, 1) } },
        select: { id: true, activityType: true, startDateLocal: true, durationMin: true, distanceKm: true },
      });
      const twin = recorded.find((a) =>
        isSameSession(
          { ...a, durationMin: Number(a.durationMin), distanceKm: a.distanceKm == null ? null : Number(a.distanceKm) },
          { activityType, startDateLocal: startWall, durationMin, distanceKm: null }
        )
      );
      activityId =
        twin?.id ??
        (
          await tx.activity.create({
            data: {
              userId,
              source: "manual",
              name: title,
              activityType,
              durationMin,
              startDate: startWall,
              startDateLocal: startWall,
            },
            select: { id: true },
          })
        ).id;
    }

    const row = await tx.guidedWorkoutSession.create({
      data: {
        userId,
        guidedWorkoutId: workout?.id ?? null,
        title,
        startedAt,
        finishedAt,
        completed,
        bailedAtExercise,
        durationMin,
        activityId,
      },
    });

    if (workout && completed) {
      await tx.guidedWorkout.update({
        where: { id: workout.id },
        data: { timesCompleted: { increment: 1 }, lastUsedAt: finishedAt },
      });
      // Matching by day only finds a session done on its own date. Done a day
      // late it stayed "missed" next to an unplanned workout.
      if (workout.plannedWorkoutId) {
        const day = parseWall(dateInTimezone(startedAt, timezone));
        await tx.plannedWorkout.updateMany({
          where: {
            id: workout.plannedWorkoutId,
            plan: { userId },
            status: { not: "completed" },
            date: { gte: addDaysWall(day, -PLAN_SESSION_REACH_DAYS), lte: addDaysWall(day, PLAN_SESSION_REACH_DAYS) },
          },
          data: { status: "completed" },
        });
      }
    }
    return { sessionId: row.id, activityId };
  });

  return NextResponse.json({ ok: true, ...result }, { status: 201 });
}
