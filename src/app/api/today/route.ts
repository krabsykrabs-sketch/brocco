import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { getAgenda, todayInTimezone, parseWall } from "@/lib/schedule";
import { isCompatibleType, RUN_TYPES } from "@/lib/activity-types";
import { groupActivitiesByDay, workoutOutcome, isAutoDetectable } from "@/lib/plan-progress";
import { addDaysWall, wallDateString } from "@/lib/schedule";
import { resolveFeatures } from "@/lib/features";
import { format, startOfWeek, endOfWeek, addDays } from "date-fns";

/**
 * GET /api/today — everything the Today screen needs in one fetch.
 * The morning briefing is fetched separately (/api/briefing) because it can
 * take a few seconds to generate.
 */
export async function GET() {
  try {
    const session = await getSession();
    if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const userId = session.userId;

    const [user, profile] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
      prisma.userProfile.findUnique({ where: { userId } }),
    ]);
    if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });

    const today = todayInTimezone(profile.timezone);
    const todayDate = parseWall(today);
    const features = resolveFeatures(profile.features);

    // --- Today's agenda: events + workouts (incl. rest) ---
    // Disabled domains come back empty so the Today screen naturally shows
    // the classic training-only view.
    const agenda = await getAgenda(userId, today, today, { includeRestWorkouts: true });
    if (!features.calendar) agenda.events = [];

    // --- Today's actual activities (to mark the workout as done) ---
    // Half-open [00:00, next 00:00): "<= 23:59" dropped anything that
    // started in the day's last minute (Strava times carry seconds).
    const dayStart = todayDate;
    const dayEndExclusive = addDaysWall(todayDate, 1);
    const todayActivities = await prisma.activity.findMany({
      where: { userId, startDateLocal: { gte: dayStart, lt: dayEndExclusive } },
      orderBy: { startDateLocal: "asc" },
      select: {
        id: true, name: true, activityType: true, distanceKm: true,
        avgPacePerKm: true, avgHeartRate: true, durationMin: true,
      },
    });

    const stravaConnected = !!profile.stravaAccessToken;
    // One activity ticks off one session: with two runs planned, the morning
    // run must not complete the evening one as well.
    const usedToday = new Set<string>();
    const matchToday = (activityType: string): boolean => {
      const a = todayActivities.find((x) => !usedToday.has(x.id) && isCompatibleType(activityType, x.activityType));
      if (a) usedToday.add(a.id);
      return !!a;
    };
    const workouts = agenda.workouts.map((w) => ({
      ...w,
      completed: (w.workoutType !== "rest" && matchToday(w.activityType)) || w.status === "completed",
      // False = the app has no way to notice this session happening, so the
      // UI offers a one-tap Done / Skipped instead of waiting for a sync.
      detectable: isAutoDetectable(w.activityType, stravaConnected),
    }));

    // --- Recent sessions the app can't detect, still unanswered ---
    // Only these ever get asked about: a Strava runner's runs will sync, so
    // they never see this. Three-day window — after that we stop asking.
    const lookbackStart = addDaysWall(todayDate, -3);
    const lookbackEnd = addDaysWall(todayDate, -1);
    const [pastPlanned, pastActivities] = await Promise.all([
      prisma.plannedWorkout.findMany({
        where: {
          plan: { userId, status: "active" },
          date: { gte: lookbackStart, lte: lookbackEnd },
          status: "planned",
          workoutType: { not: "rest" },
        },
        orderBy: { date: "desc" },
        select: { id: true, title: true, date: true, activityType: true, workoutType: true, status: true, targetDurationMin: true },
      }),
      prisma.activity.findMany({
        where: { userId, startDateLocal: { gte: lookbackStart, lt: addDaysWall(lookbackEnd, 1) } },
        select: { activityType: true, startDateLocal: true },
      }),
    ]);
    const pastByDay = groupActivitiesByDay(pastActivities);
    const unconfirmed = pastPlanned
      .filter((pw) =>
        workoutOutcome(
          { dateStr: wallDateString(pw.date), activityType: pw.activityType, workoutType: pw.workoutType, status: pw.status, detectable: isAutoDetectable(pw.activityType, stravaConnected) },
          pastByDay,
          today
        ).outcome === "unconfirmed"
      )
      .map((pw) => ({
        workoutId: pw.id,
        title: pw.title,
        date: wallDateString(pw.date),
        activityType: pw.activityType,
        targetDurationMin: pw.targetDurationMin,
      }));

    // --- Week summary (Mon-Sun around the user's today) ---
    const weekStart = startOfWeek(todayDate, { weekStartsOn: 1 });
    const weekEnd = endOfWeek(todayDate, { weekStartsOn: 1 });

    const [weekActivities, weekPlanned, activePlan] = await Promise.all([
      prisma.activity.findMany({
        where: { userId, startDateLocal: { gte: weekStart, lte: weekEnd } },
        select: { activityType: true, distanceKm: true, startDateLocal: true },
      }),
      prisma.plannedWorkout.findMany({
        where: { plan: { userId, status: "active" }, date: { gte: weekStart, lte: weekEnd } },
        select: { weekNumber: true, workoutType: true, activityType: true, targetDistanceKm: true, date: true, status: true },
      }),
      prisma.plan.findFirst({
        where: { userId, status: "active" },
        select: { id: true, name: true, raceDate: true, endDate: true },
      }),
    ]);

    const weekRunKm = weekActivities
      .filter((a) => RUN_TYPES.includes(a.activityType))
      .reduce((s, a) => s + (a.distanceKm ? Number(a.distanceKm) : 0), 0);
    // Planned volume is a RUNNING metric. Summing per-workout distances
    // undercounts whenever a run carries no target_distance_km (e.g. a plain
    // "Easy Run"), which made actual mileage look over target. The plan's
    // per-week target_km is the authoritative figure — fetched below and used
    // when present; the run-only workout sum is just a fallback.
    const weekPlannedKmFallback = weekPlanned
      .filter((w) => w.workoutType !== "rest" && w.activityType === "run")
      .reduce((s, w) => s + (w.targetDistanceKm ? Number(w.targetDistanceKm) : 0), 0);

    let completedSessions = 0;
    const nonRest = weekPlanned.filter((w) => w.workoutType !== "rest");
    const weekByDay = groupActivitiesByDay(weekActivities);
    const usedWeek = new Set<(typeof weekActivities)[number]>();
    for (const w of nonRest) {
      const wDate = wallDateString(w.date);
      if (wDate > today) continue;
      // The STORED status, as the plan tab and calendar pass it: a session
      // ticked off by hand ("Done" on an undetectable climb) has no activity
      // to match and was never counted here while every other screen did.
      const { outcome } = workoutOutcome(
        { dateStr: wDate, activityType: w.activityType, workoutType: w.workoutType, status: w.status },
        weekByDay,
        today,
        usedWeek
      );
      if (outcome === "done") completedSessions++;
    }

    let totalWeeks = 0;
    let currentPhaseName: string | null = null;
    let currentWeekTargetKm: number | null = null;
    const currentWeekNumber = weekPlanned[0]?.weekNumber ?? null;
    if (activePlan) {
      const weeks = await prisma.planWeek.findMany({
        where: { planId: activePlan.id },
        select: { weekNumber: true, targetKm: true, phase: { select: { name: true } } },
      });
      totalWeeks = weeks.length;
      if (currentWeekNumber != null) {
        const cw = weeks.find((w) => w.weekNumber === currentWeekNumber);
        currentPhaseName = cw?.phase?.name ?? null;
        currentWeekTargetKm = cw?.targetKm != null ? Number(cw.targetKm) : null;
      }
    }
    // Authoritative planned running volume: the week's target_km, falling back
    // to the run-only workout sum when a plan has no per-week target.
    const weekPlannedKm = currentWeekTargetKm ?? weekPlannedKmFallback;

    // A block ends when its last week does — not when its race date passes
    // (a general-fitness plan has none and used to run forever), and compared
    // as wall dates so race-day morning isn't already "expired".
    const planExpired = activePlan ? wallDateString(activePlan.endDate) < today : false;

    // --- Next 3 days preview (small "coming up" strip) ---
    const upcomingAgenda = await getAgenda(
      userId,
      addDays(todayDate, 1).toISOString().slice(0, 10),
      addDays(todayDate, 3).toISOString().slice(0, 10)
    );
    if (!features.calendar) upcomingAgenda.events = [];

    const activityCount = await prisma.activity.count({ where: { userId } });

    return NextResponse.json({
      date: today,
      userName: user?.name || "Athlete",
      timezone: profile.timezone,
      events: agenda.events,
      workouts,
      unconfirmed,
      activities: todayActivities.map((a) => ({
        ...a,
        distanceKm: a.distanceKm ? Number(a.distanceKm) : null,
        durationMin: a.durationMin ? Number(a.durationMin) : null,
      })),
      upcoming: {
        events: upcomingAgenda.events,
        workouts: upcomingAgenda.workouts,
      },
      weekSummary: {
        runKm: Math.round(weekRunKm * 10) / 10,
        plannedKm: Math.round(weekPlannedKm * 10) / 10,
        completedSessions,
        totalSessions: nonRest.length,
        weekNumber: currentWeekNumber,
        totalWeeks,
        phaseName: currentPhaseName,
        weekStart: format(weekStart, "MMM d"),
        weekEnd: format(weekEnd, "MMM d"),
      },
      hasActivePlan: !!activePlan,
      planExpired,
      activePlanName: activePlan?.name || null,
      stravaConnected: !!profile.stravaAccessToken,
      stravaNeedsReconnect: profile.stravaNeedsReconnect,
      activityCount,
      // False only for accounts that have never seen the first-run sheet
      onboardingCompleted: profile.onboardingCompleted,
    });
  } catch (err) {
    console.error("Today error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
