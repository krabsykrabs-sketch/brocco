import { prisma } from "@/lib/db";
import { addDaysWall } from "@/lib/schedule";
import { weekStartWallFor } from "@/lib/week-training";
import { resolvePlannedKm, type PlannedKm, type PlannedKmInput } from "@/lib/planned-km";

/**
 * Planned running km for one calendar week of the athlete's active plan —
 * the database half of the single rule in planned-km.ts. Every surface that
 * states "X km of Y planned" (opener, briefing, weekly review) calls this;
 * the chat context applies the same resolvePlannedKm to the rows it has
 * already loaded.
 *
 * @param weekStartWall Monday of the week, as a wall date (see weekStartWallFor)
 * @param workouts      that week's planned workouts, if the caller already has
 *                      them; loaded here otherwise
 */
export async function plannedKmForWeek(
  userId: string,
  weekStartWall: Date,
  workouts?: PlannedKmInput[]
): Promise<PlannedKm> {
  const weekEndWall = addDaysWall(weekStartWall, 6);
  const [planWeek, planned] = await Promise.all([
    // A plan week starts on its Monday — or, for a mid-week "week 0", on the
    // plan's first day — so its start date falls inside the calendar week
    // either way. Last match wins, as everywhere else weeks are resolved.
    prisma.planWeek.findFirst({
      where: { plan: { userId, status: "active" }, startDate: { gte: weekStartWall, lte: weekEndWall } },
      orderBy: { weekNumber: "desc" },
      select: { targetKm: true },
    }),
    workouts
      ? Promise.resolve(workouts)
      : prisma.plannedWorkout.findMany({
          where: { plan: { userId, status: "active" }, date: { gte: weekStartWall, lte: weekEndWall } },
          select: { workoutType: true, activityType: true, status: true, targetDistanceKm: true },
        }),
  ]);
  return resolvePlannedKm(planWeek?.targetKm ?? null, planned);
}

/** Same, for the week containing `todayStr` ("yyyy-MM-dd"). */
export function plannedKmForCurrentWeek(userId: string, todayStr: string, workouts?: PlannedKmInput[]): Promise<PlannedKm> {
  return plannedKmForWeek(userId, weekStartWallFor(todayStr), workouts);
}
