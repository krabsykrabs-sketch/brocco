import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { getEventOccurrences, getPlannedWorkouts, parseWall, addDaysWall, wallDateString } from "@/lib/schedule";
import { activityDayKey } from "@/lib/plan-progress";
import { parseEventInput } from "@/lib/validation";
import type { EventCategory, RecurrenceFreq } from "@prisma/client";

const CATEGORIES = ["work", "family", "training", "social", "health", "birthday", "other"];
const FREQS = ["none", "daily", "weekly", "monthly", "yearly"];

/** GET /api/events?from=yyyy-MM-dd&to=yyyy-MM-dd — expanded occurrences + read-through workouts */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from")?.slice(0, 10);
  const to = searchParams.get("to")?.slice(0, 10);
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return NextResponse.json({ error: "from and to (yyyy-MM-dd) required" }, { status: 400 });
  }

  const [events, workouts, rawActivities] = await Promise.all([
    getEventOccurrences(session.userId, from, to),
    getPlannedWorkouts(session.userId, from, to, { includeRest: false }),
    // Completed activities in range (all sources: Strava, chat-logged,
    // in-app workout player) so the calendar can show done vs. planned.
    // 1-day pad on the DB filter absorbs timezone offsets; the day-key
    // filter below trims back to the requested range.
    prisma.activity.findMany({
      where: {
        userId: session.userId,
        startDateLocal: {
          gte: new Date(parseWall(from).getTime() - 86400000),
          lte: new Date(parseWall(to).getTime() + 2 * 86400000),
        },
      },
      orderBy: { startDateLocal: "asc" },
      select: {
        id: true,
        name: true,
        activityType: true,
        distanceKm: true,
        durationMin: true,
        avgPacePerKm: true,
        startDateLocal: true,
        source: true,
      },
    }),
  ]);

  const activities = rawActivities
    .map((a) => ({
      activityId: a.id,
      date: activityDayKey(a.startDateLocal),
      name: a.name,
      activityType: a.activityType,
      distanceKm: a.distanceKm ? Number(a.distanceKm) : null,
      durationMin: a.durationMin ? Number(a.durationMin) : null,
      avgPacePerKm: a.avgPacePerKm,
      source: a.source,
    }))
    .filter((a) => a.date >= from && a.date <= to);

  // The week goal as the plan states it, so the calendar shows the same number
  // as Today and Plan. Keyed by Monday; a plan may open with a partial week.
  const planWeeks = await prisma.planWeek.findMany({
    where: {
      plan: { userId: session.userId, status: "active" },
      startDate: { gte: addDaysWall(parseWall(from), -6), lte: parseWall(to) },
      targetKm: { not: null },
    },
    orderBy: { startDate: "asc" },
    select: { startDate: true, targetKm: true },
  });
  const weekTargets: Record<string, number> = {};
  for (const w of planWeeks) {
    const monday = wallDateString(addDaysWall(w.startDate, -((w.startDate.getUTCDay() + 6) % 7)));
    weekTargets[monday] = Number(w.targetKm);
  }

  // The calendar needs this to tell "missed" from "no way to know".
  const evProfile = await prisma.userProfile.findUnique({
    where: { userId: session.userId },
    select: { stravaAccessToken: true },
  });
  return NextResponse.json({ events, workouts, activities, weekTargets, stravaConnected: !!evProfile?.stravaAccessToken });
}

/** POST /api/events — create event (manual form) */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Bad JSON, an unparsable date or a non-numeric number used to reach
  // Prisma and come back as a 500; they are the caller's mistake → 400.
  const body = await request.json().catch(() => null);
  const parsed = parseEventInput(body, "create");
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const input = parsed.input;
  const start = input.start!;

  const allDay = input.allDay ?? start.length <= 10;
  const event = await prisma.event.create({
    data: {
      userId: session.userId,
      title: input.title!,
      location: input.location ?? null,
      notes: input.notes ?? null,
      category: (CATEGORIES.includes(body.category) ? body.category : "other") as EventCategory,
      startAt: parseWall(start),
      endAt: input.end ? parseWall(input.end) : null,
      allDay,
      recurrence: (FREQS.includes(body.recurrence) ? body.recurrence : "none") as RecurrenceFreq,
      recurrenceInterval: input.recurrenceInterval ?? 1,
      recurrenceUntil: input.recurrenceUntil ? parseWall(input.recurrenceUntil) : null,
      recurrenceCount: input.recurrenceCount ?? null,
      reminderMinutes: input.reminderMinutes ?? null,
    },
  });

  return NextResponse.json({ event: { id: event.id } }, { status: 201 });
}
