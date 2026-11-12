import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { wallClockDate } from "@/lib/schedule";

// A session reported as started further back than this (or in the future) is
// a broken client clock, not a workout — fall back to "now".
const MAX_SESSION_AGE_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * POST /api/guided-workouts/sessions — record a played session.
 * Completed sessions also log a manual strength Activity (so they count
 * toward plan matching and weekly goals) and bump the saved workout's
 * counters. Bailed sessions record history only — no activity.
 * Returns ids so the client's undo toast can remove everything again.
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
  const startedAt =
    Number.isFinite(startedAtMs) &&
    startedAtMs <= now.getTime() + CLOCK_SKEW_MS &&
    startedAtMs >= now.getTime() - MAX_SESSION_AGE_MS
      ? new Date(startedAtMs)
      : now;

  // Only link a workout the user actually owns
  let workoutId: string | null = null;
  if (typeof body.workoutId === "string" && body.workoutId) {
    const w = await prisma.guidedWorkout.findFirst({
      where: { id: body.workoutId, userId },
      select: { id: true },
    });
    workoutId = w?.id ?? null;
  }

  // Manual activities hold the athlete's WALL CLOCK in both date columns
  // (the convention every day-key lookup relies on — see lib/schedule.ts).
  // This used to store the UTC instant, so an evening session in a
  // US-west timezone landed on tomorrow's date and one just after midnight
  // in Berlin on yesterday's. The day is the one the session STARTED on,
  // the same rule Strava's start_date_local follows.
  let activity: { id: string } | null = null;
  if (completed) {
    const profile = await prisma.userProfile.findUnique({ where: { userId }, select: { timezone: true } });
    const startWall = wallClockDate(startedAt, profile?.timezone || "Europe/Berlin");
    activity = await prisma.activity.create({
      data: {
        userId,
        source: "manual",
        name: title,
        activityType: "WeightTraining",
        durationMin,
        startDate: startWall,
        startDateLocal: startWall,
      },
    });
  }

  const row = await prisma.guidedWorkoutSession.create({
    data: {
      userId,
      guidedWorkoutId: workoutId,
      title,
      startedAt,
      completed,
      bailedAtExercise,
      durationMin,
      activityId: activity?.id ?? null,
    },
  });

  if (workoutId && completed) {
    await prisma.guidedWorkout.update({
      where: { id: workoutId },
      data: { timesCompleted: { increment: 1 }, lastUsedAt: now },
    });
  }

  return NextResponse.json({ ok: true, sessionId: row.id, activityId: activity?.id ?? null }, { status: 201 });
}
