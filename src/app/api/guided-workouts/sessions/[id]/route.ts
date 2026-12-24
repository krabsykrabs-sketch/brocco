import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";

/**
 * DELETE /api/guided-workouts/sessions/[id] — the undo behind auto-logging:
 * removes the session row, its logged activity, rolls back the saved
 * workout's completion counter and reopens the planned workout it settled.
 * An activity Strava recorded stays: undoing our log doesn't undo the watch's.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const row = await prisma.guidedWorkoutSession.findFirst({
    where: { id, userId: session.userId },
  });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Reopen the planned workout — unless another run of it still stands.
  const planned = row.completed && row.guidedWorkoutId
    ? await prisma.guidedWorkout.findFirst({
        where: {
          id: row.guidedWorkoutId,
          userId: session.userId,
          plannedWorkoutId: { not: null },
          sessions: { none: { completed: true, id: { not: row.id } } },
        },
        select: { plannedWorkoutId: true },
      })
    : null;

  await prisma.$transaction([
    ...(planned?.plannedWorkoutId
      ? [
          prisma.plannedWorkout.updateMany({
            where: { id: planned.plannedWorkoutId, plan: { userId: session.userId }, status: "completed" },
            data: { status: "planned" },
          }),
        ]
      : []),
    prisma.guidedWorkoutSession.delete({ where: { id: row.id } }),
    ...(row.activityId
      ? [prisma.activity.deleteMany({ where: { id: row.activityId, userId: session.userId, source: "manual" } })]
      : []),
    ...(row.guidedWorkoutId && row.completed
      ? [
          prisma.guidedWorkout.updateMany({
            where: { id: row.guidedWorkoutId, userId: session.userId, timesCompleted: { gt: 0 } },
            data: { timesCompleted: { decrement: 1 } },
          }),
        ]
      : []),
  ]);

  return NextResponse.json({ ok: true });
}
