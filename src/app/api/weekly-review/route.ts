import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import {
  getAgenda,
  renderAgendaText,
  todayInTimezone,
  nowInTimezone,
  parseWall,
  wallDateString,
  addDaysWall,
} from "@/lib/schedule";
import { RUN_TYPES } from "@/lib/activity-types";
import { groupActivitiesByDay, workoutOutcome, isAutoDetectable } from "@/lib/plan-progress";
import { resolveFeatures } from "@/lib/features";
import type { ActivityAnalysis } from "@/lib/heart-rate-analysis";
import { format } from "date-fns";
import { COACH_MODEL } from "@/lib/models";
import { rateLimit } from "@/lib/rate-limit";
import { generateNumberChecked } from "@/lib/number-guard";
import { sportProfile, totalMinutes } from "@/lib/sport";
import { serverTranslator } from "@/lib/i18n-server";
import { resolveLang, fmtNumber } from "@/lib/i18n";
import { plannedKmForWeek } from "@/lib/week-plan-km";
import { describePlannedKm } from "@/lib/planned-km";
import { quoteUntrusted, cleanUntrusted, proseLanguageLine, UNTRUSTED_LEGEND } from "@/lib/prompt-text";

const anthropic = new Anthropic();

/** Monday of the week containing the given "yyyy-MM-dd", UTC-anchored. */
function mondayOf(dateStr: string): Date {
  const d = parseWall(dateStr);
  const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  return addDaysWall(d, -(dow - 1));
}

/**
 * GET /api/weekly-review — Brocco's week recap + next-week preview.
 *
 * Display window: Sunday from 17:00 (reviewing the week that's ending)
 * through the whole of Monday (reviewing the week that just ended). Outside
 * the window returns {available:false}. Generated lazily on first request
 * in the window, cached per (user, week). ?force=1 bypasses the window and
 * reviews the current week-to-date (useful for testing and the curious).
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = session.userId;

  const profile = await prisma.userProfile.findUnique({ where: { userId } });
  const lang = resolveLang(profile?.language);
  const t = serverTranslator(lang);
  if (!profile) return NextResponse.json({ error: t("api.profileNotFound") }, { status: 404 });

  const force = new URL(request.url).searchParams.get("force") === "1";
  // force bypasses both the window AND the cache read — a model call on
  // every hit. Cap it.
  if (force && !rateLimit(`weekly-review-force:${userId}`, 5, 60 * 60 * 1000)) {
    return NextResponse.json({ error: t("api.weeklyReview.tooManyForced") }, { status: 429 });
  }
  const localNow = nowInTimezone(profile.timezone); // yyyy-MM-ddTHH:mm
  const today = localNow.slice(0, 10);
  const dow = parseWall(today).getUTCDay(); // 0=Sun .. 6=Sat
  const hour = Number(localNow.slice(11, 13));

  let reviewWeekStart: Date | null = null;
  if (dow === 0 && hour >= 17) {
    reviewWeekStart = mondayOf(today); // Sunday evening: the week now ending
  } else if (dow === 1) {
    reviewWeekStart = addDaysWall(mondayOf(today), -7); // Monday: last week
  } else if (force) {
    reviewWeekStart = mondayOf(today); // testing: current week so far
  }

  if (!reviewWeekStart) {
    return NextResponse.json({ available: false });
  }

  const weekStartStr = wallDateString(reviewWeekStart);
  const weekEndStr = wallDateString(addDaysWall(reviewWeekStart, 6));

  // Cached?
  const existing = await prisma.weeklyReview.findUnique({
    where: { userId_weekStart: { userId, weekStart: reviewWeekStart } },
  });
  // A review rendered Sunday evening is written while the week is still
  // running; serving it again on Monday repeated "you missed your long run"
  // about a run done at 18:00. On Monday, regenerate anything from before.
  const staleFromSunday = dow === 1 && existing && existing.createdAt < mondayOf(today);
  if (existing && !force && !staleFromSunday) {
    return NextResponse.json({ available: true, review: existing.content, weekStart: weekStartStr });
  }

  // --- Assemble the week's story ---
  const features = resolveFeatures(profile.features);
  const weekStartDt = reviewWeekStart;
  const weekEndDt = parseWall(`${weekEndStr}T23:59`);

  const prevWeekStartStr = wallDateString(addDaysWall(reviewWeekStart, -7));
  const [activities, planned, agendaNext] = await Promise.all([
    prisma.activity.findMany({
      where: { userId, startDateLocal: { gte: weekStartDt, lte: weekEndDt } },
      orderBy: { startDateLocal: "asc" },
      select: {
        name: true, activityType: true, distanceKm: true, avgPacePerKm: true,
        avgHeartRate: true, startDateLocal: true, activityAnalysis: true, durationMin: true,
      },
    }),
    prisma.plannedWorkout.findMany({
      where: { plan: { userId, status: "active" }, date: { gte: weekStartDt, lte: weekEndDt } },
      orderBy: { date: "asc" },
    }),
    // Next week's preview: workouts + (if enabled) events
    getAgenda(userId, wallDateString(addDaysWall(reviewWeekStart, 7)), wallDateString(addDaysWall(reviewWeekStart, 13))),
  ]);
  if (!features.calendar) agendaNext.events = [];

  // Recap numbers
  const runs = activities.filter((a) => RUN_TYPES.includes(a.activityType));
  const runKm = runs.reduce((s, a) => s + (a.distanceKm ? Number(a.distanceKm) : 0), 0);
  const nonRest = planned.filter((w) => w.workoutType !== "rest");
  // Planned km by the one shared rule (lib/planned-km.ts): the week's
  // target when the plan sets one, else the sum of the planned RUNS. This
  // was the sum of every planned session's distance — bike km included —
  // and disagreed with the figure the chat context gave for the same week.
  const plannedWeek = await plannedKmForWeek(userId, reviewWeekStart, planned);
  const plannedKm = plannedWeek.km;

  // The same matcher every other surface uses: consumes activities (a
  // double day needs two), honours skipped/covered status, and keeps
  // "unconfirmed" (no way to detect) apart from "missed".
  let completed = 0;
  const missed: string[] = [];
  const unconfirmed: string[] = [];
  const byDayReview = groupActivitiesByDay(activities);
  const usedReview = new Set<(typeof activities)[number]>();
  const reviewStrava = !!profile.stravaAccessToken;
  for (const w of nonRest) {
    const wDate = wallDateString(w.date);
    const { outcome } = workoutOutcome(
      { dateStr: wDate, activityType: w.activityType, workoutType: w.workoutType, status: w.status, detectable: isAutoDetectable(w.activityType, reviewStrava) },
      byDayReview,
      today,
      usedReview
    );
    if (outcome === "done") completed++;
    else if (outcome === "missed") missed.push(`${w.title} (${format(new Date(w.date), "EEE")})`);
    else if (outcome === "unconfirmed") unconfirmed.push(w.title);
  }

  // Intensity flags from HR analysis
  const intensityNotes: string[] = [];
  for (const a of activities) {
    const an = a.activityAnalysis as unknown as ActivityAnalysis | null;
    if (!an) continue;
    // Activity names are free text from Strava / the athlete — quoted as data.
    const name = quoteUntrusted(a.name);
    if (an.effortVsPlanned === "harder_than_planned") intensityNotes.push(`${name}: harder than planned`);
    if (an.effortVsPlanned === "easier_than_planned") intensityNotes.push(`${name}: easier than planned`);
    if (an.decouplingPct != null && an.decouplingPct >= 8) intensityNotes.push(`${name}: high cardiac drift (+${an.decouplingPct}%)`);
  }

  // Best run (longest)
  const longest = runs.reduce<(typeof runs)[number] | null>(
    (best, a) => (!best || Number(a.distanceKm || 0) > Number(best.distanceKm || 0) ? a : best),
    null
  );

  // A climber's review used to open with "Running: 0.0km of 0km planned".
  const sp = sportProfile(profile.primarySport);
  let dataBlock = `WEEK REVIEWED: ${weekStartStr} to ${weekEndStr}${force && dow !== 0 && dow !== 1 ? " (week still in progress)" : ""}\n`;
  if (sp.sessionsBased) {
    dataBlock += `Training (${sp.sport}): ${completed}/${nonRest.length} planned sessions completed; ${activities.length} sessions recorded, ${totalMinutes(activities)} minutes in total${runKm > 0 ? `; plus ${runKm.toFixed(1)}km of running` : ""}.\n`;
  } else {
    dataBlock +=
      plannedWeek.source === "none"
        ? `Running: ${runKm.toFixed(1)}km (no running km were planned); sessions completed ${completed}/${nonRest.length}.\n`
        : `Running: ${runKm.toFixed(1)}km of ${describePlannedKm(plannedWeek)}; sessions completed ${completed}/${nonRest.length}.\n`;
  }
  if (missed.length) dataBlock += `Missed: ${missed.join(", ")}.\n`;
  if (unconfirmed.length) dataBlock += `Unconfirmed (no way to auto-detect these — they may have happened; never call them missed): ${unconfirmed.join(", ")}.\n`;
  if (!sp.sessionsBased && longest && Number(longest.distanceKm || 0) > 0) {
    dataBlock += `Longest run: ${quoteUntrusted(longest.name)} ${Number(longest.distanceKm).toFixed(1)}km${longest.avgPacePerKm ? ` @ ${longest.avgPacePerKm}` : ""}.\n`;
  }
  if (intensityNotes.length) dataBlock += `Intensity flags: ${intensityNotes.join("; ")}.\n`;
  dataBlock += `\nNEXT WEEK:\n${renderAgendaText({
    ...agendaNext,
    events: agendaNext.events.map((e) => ({
      ...e,
      title: quoteUntrusted(e.title, 100),
      location: e.location ? cleanUntrusted(e.location, 80) : e.location,
    })),
  })}`;

  let content: string | null = null;
  try {
    // Same distance check as the briefing and the opener — this is the most
    // number-dense of the three generators and was the only one unguarded.
    content = await generateNumberChecked(dataBlock, [], "weekly-review", async (correction) => {
      const response = await anthropic.messages.create({
        model: COACH_MODEL,
        // The model thinks by default and thinking shares this cap — 400 would
        // truncate. Low effort: this is templated prose, not coaching strategy.
        max_tokens: 4000,
        output_config: { effort: "low" },
        system: `You are Brocco, a broccoli ${sp.coachNoun} and life assistant, writing the weekly review shown on the Today screen. 4-6 short sentences, two parts: (1) the week that was — headline numbers, one genuine highlight, one honest observation (missed sessions, intensity discipline) without nagging; (2) next week — the key session, any calendar collisions with training worth flagging, and one concrete focus. Quote only figures that appear in the data — never calculate or estimate distances${sp.sessionsBased ? "; this athlete trains in sessions and minutes, never talk in kilometres unless the data lists running" : ""}. Plain text, no markdown, no greeting, no questions. Direct, warm, specific. A single vegetable flourish is allowed if it earns its place. ${UNTRUSTED_LEGEND}${proseLanguageLine(profile.language)}`,
        messages: [
          {
            role: "user",
            content: `${dataBlock}\n\nWrite the weekly review.${correction ? `\n\n${correction}` : ""}`,
          },
        ],
      });
      // find(), not content[0] — with thinking enabled the first block is a
      // thinking block and content[0] silently misses the text.
      const block = response.content.find((b) => b.type === "text");
      return block && block.type === "text" ? block.text.trim() : "";
    });
  } catch (err) {
    console.error("Weekly review generation error:", err);
  }
  if (!content) {
    content = sp.sessionsBased
      ? t("fallback.weeklyReview.sessions", { completed, planned: nonRest.length, minutes: totalMinutes(activities) })
      : t("fallback.weeklyReview.km", {
          km: fmtNumber(runKm, lang, 1, 1),
          plannedKm: fmtNumber(plannedKm, lang, 0),
          completed,
          planned: nonRest.length,
        });
  }

  await prisma.weeklyReview.upsert({
    where: { userId_weekStart: { userId, weekStart: reviewWeekStart } },
    create: { userId, weekStart: reviewWeekStart, content },
    update: { content, createdAt: new Date() },
  });

  return NextResponse.json({ available: true, review: content, weekStart: weekStartStr });
}
