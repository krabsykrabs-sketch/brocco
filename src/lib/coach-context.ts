import { prisma } from "@/lib/db";
import { reconcileWeek, currentWeekStart } from "@/lib/weekly-goals";
import { normalizeEquipment } from "@/lib/equipment";
import { subDays, subWeeks, startOfWeek, endOfWeek, format, addDays } from "date-fns";
import {
  getAgenda,
  renderAgendaText,
  getUpcomingBirthdays,
  todayInTimezone,
  nowInTimezone,
  parseWall,
  wallDateString,
  formatDateShort,
  addDaysWall,
} from "@/lib/schedule";
import { groupActivitiesByDay, workoutOutcome, activityDayKey, isAutoDetectable } from "@/lib/plan-progress";
import { getPaceCurve, formatTimeSec, formatPaceSec } from "@/lib/run-trends";
import type { StravaLap } from "@/lib/strava";
import type { ActivityAnalysis } from "@/lib/heart-rate-analysis";
import { renderCoachingNotes } from "@/lib/coaching-notes";
import { resolveFeatures, anyLifeFeature, type Features } from "@/lib/features";
import { recentConversationSummaries, recentConversationTail } from "@/lib/conversation-memory";
import { resolveLang, LANGUAGE_FULL } from "@/lib/i18n";
import { quoteUntrusted, cleanUntrusted, formatInstantInTz, UNTRUSTED_LEGEND } from "@/lib/prompt-text";
import { resolvePlannedKm, describePlannedKm } from "@/lib/planned-km";
import { weekTrainingFigures } from "@/lib/week-training";
import { ADJUST_WINDOW_DAYS } from "@/lib/plan-changes";

/**
 * Build the coaching context for the AI system prompt.
 * Target: ~1500-2000 tokens. Summarize, don't dump raw JSON.
 */
export async function buildCoachContext(userId: string, opts?: { currentSessionId?: string }): Promise<string> {
  const now = new Date();

  const [user, profile, recentActivities, healthNotes] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    prisma.userProfile.findUnique({ where: { userId } }),
    prisma.activity.findMany({
      where: {
        userId,
        startDateLocal: { gte: subDays(now, 14) },
      },
      orderBy: { startDateLocal: "desc" },
      select: {
        name: true,
        activityType: true,
        source: true,
        distanceKm: true,
        durationMin: true,
        movingTimeMin: true,
        avgPacePerKm: true,
        avgHeartRate: true,
        elevationGainM: true,
        perceivedEffort: true,
        startDateLocal: true,
        activityAnalysis: true,
        laps: true,
      },
    }),
    prisma.healthLog.findMany({
      where: { userId, status: "active" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        value: true,
        entryType: true,
        description: true,
        bodyPart: true,
        severity: true,
        date: true,
      },
    }),
  ]);

  if (!profile) return "";

  const userName = user?.name || "Runner";

  // --- Profile ---
  // Strava state is part of the profile: without it Brocco can't tell a
  // brand-new user (no history to learn from — ask them to connect) from
  // someone who genuinely hasn't run lately.
  const stravaConnected = !!profile.stravaAccessToken;
  const profileBlock = [
    `PROFILE:`,
    `- Name: ${userName}`,
    profile.goalRace ? `- Goal: ${profile.goalRace}${profile.goalTime ? `, ${profile.goalTime}` : ""}` : `- Goal: General fitness`,
    profile.goalRaceDate ? `- Race date: ${format(new Date(profile.goalRaceDate), "MMM d, yyyy")}` : null,
    profile.yearsRunning != null ? `- Running experience: ${profile.yearsRunning} years` : null,
    profile.weeklyKmBaseline ? `- Baseline: ~${Number(profile.weeklyKmBaseline)} km/week` : null,
    `- Timezone: ${profile.timezone}`,
    stravaConnected
      ? `- Strava: connected (their recorded history is below — trust it)`
      : `- Strava: NOT CONNECTED — no training history available (see the STRAVA section of your instructions).`,
  ].filter(Boolean).join("\n");

  // --- Coaching notes ---
  const coachingNotesBlock = renderCoachingNotes(profile.coachingNotes);

  // --- Current plan (this week reconciled + next 2 weeks) ---
  const planBlock = await buildPlanContext(userId, profile.timezone);

  // --- Flexible weekly goals (days unspecified, counted from activities) ---
  const goalsBlock = await buildWeeklyGoalsContext(userId, profile.timezone);

  // --- Recent activities (last 14 days, summarized) ---
  let activitiesBlock = "RECENT TRAINING (last 14 days):\n";
  if (recentActivities.length === 0) {
    activitiesBlock += "No activities recorded in the last 14 days.";
  } else {
    activitiesBlock += recentActivities
      .map((a) => {
        const date = format(new Date(a.startDateLocal), "MMM d (EEE)");
        const dist = a.distanceKm ? `${Number(a.distanceKm).toFixed(1)}km` : "";
        const dur = a.durationMin ? `${Math.round(Number(a.durationMin))}min` : "";
        const pace = a.avgPacePerKm || "";
        const hr = a.avgHeartRate ? `HR:${a.avgHeartRate}` : "";
        const elev = a.elevationGainM && Number(a.elevationGainM) > 50 ? `+${Math.round(Number(a.elevationGainM))}m` : "";
        const parts = [dist, dur, pace, hr, elev].filter(Boolean).join(", ");
        const intensity = formatIntensityAnnotation(a.activityAnalysis);
        const lapNote = formatLapAnnotation(a.laps);
        const src = a.source === "strava" ? "strava" : "logged in app";
        // Activity names are free text from Strava / the athlete — quoted as
        // data («…», see UNTRUSTED_LEGEND), never pasted in raw.
        return `- ${date}: ${a.activityType} ${quoteUntrusted(a.name)} — ${parts} (${src})${intensity}${lapNote}`;
      })
      .join("\n");
    activitiesBlock +=
      "\n(This list includes EVERY recorded workout regardless of source — Strava, logged via chat, or done with the in-app workout player. Trust it.)";
  }

  // --- Training load (last 8 weeks) ---
  const loadBlock = await buildTrainingLoad(userId, now);

  // --- Guided workout history (progression material) ---
  const guidedBlock = await buildGuidedWorkoutContext(userId, now);

  // --- Cross-day conversation memory ---
  const [convoSummaries, convoTail] = await Promise.all([
    // The thread this request belongs to carries its own running summary at
    // the head of its history — excluded here so it isn't sent twice (and so
    // this cached block doesn't change when that summary does).
    recentConversationSummaries(userId, 3, { excludeSessionId: opts?.currentSessionId }),
    recentConversationTail(userId, { excludeSessionId: opts?.currentSessionId, maxAgeHours: 30, maxMessages: 12, maxChars: 3000 }),
  ]);
  const convoBlock = convoSummaries || convoTail
    ? `RECENT CONVERSATIONS (treat as things you already know; NEVER re-ask what's answered here):\n${[
        convoSummaries,
        // endedAt is a real instant: rendered in the athlete's zone. date-fns
        // format() used the server's, an hour or two off, presented as local.
        convoTail ? `Where you left off (${formatInstantInTz(convoTail.endedAt, profile.timezone)} the athlete's local time, verbatim tail):\n${convoTail.text}` : "",
      ].filter(Boolean).join("\n")}`
    : "";

  // --- Health notes ---
  const healthBlock = renderHealthNotes(healthNotes, now);

  // --- Life planner: schedule + birthdays (next 7 days) ---
  // Respects the user's feature toggles — with everything off, Brocco's
  // context is the classic coach package.
  const features = resolveFeatures(profile.features);
  const blocks = [profileBlock];
  if (coachingNotesBlock) blocks.push(coachingNotesBlock);
  blocks.push(planBlock, goalsBlock, activitiesBlock, loadBlock);
  if (guidedBlock) blocks.push(guidedBlock);
  if (convoBlock) blocks.push(convoBlock);
  blocks.push(healthBlock);
  if (features.calendar) {
    blocks.push(await buildLifeContext(userId, profile.timezone, features));
  }
  return blocks.join("\n\n");
}

/**
 * Active health notes, budgeted. Nothing used to mark a note resolved, so
 * every injury, weight and race result ever logged stayed "active" and the
 * block reached ~12k characters in production. Now: every active injury,
 * general notes from the last 45 days, the latest weight and the last three
 * race results — each description capped. The short id lets the coach
 * resolve a note with resolve_health_note.
 */
function renderHealthNotes(
  notes: Array<{ id: string; value: unknown; entryType: string; description: string; bodyPart: string | null; severity: string | null; date: Date }>,
  now: Date,
  opts: { resolveHint?: boolean } = {}
): string {
  const recentCutoff = subDays(now, 45);
  const isRecent = (n: { date: Date }) => new Date(n.date) >= recentCutoff;
  const shown = [
    ...notes.filter((n) => n.entryType === "injury"),
    ...notes.filter((n) => n.entryType === "note" && isRecent(n)),
    // Older notes can still matter (a condition mentioned once months ago),
    // so the newest few stay, shortened.
    ...notes.filter((n) => n.entryType === "note" && !isRecent(n)).slice(0, 8),
    ...notes.filter((n) => n.entryType === "weight").slice(0, 1),
    ...notes.filter((n) => n.entryType === "race_result").slice(0, 3),
  ];
  const hidden = notes.length - shown.length;

  let block = "ACTIVE HEALTH NOTES:\n";
  if (shown.length === 0) return block + "None.";
  block += shown
    .map((n) => {
      const date = format(new Date(n.date), "MMM d, yyyy");
      const sev = n.severity ? ` (${n.severity})` : "";
      const bp = n.bodyPart ? ` [${n.bodyPart}]` : "";
      const desc = n.description.replace(/\s+/g, " ").trim();
      const cap = n.entryType === "note" && !isRecent(n) ? 90 : 200;
      const short = desc.length > cap ? desc.slice(0, cap - 1) + "…" : desc;
      const val = n.entryType === "weight" && n.value != null ? ` ${Number(n.value)}kg` : "";
      return `- ${date}: ${n.entryType}${bp}${sev}${val} — ${short} (id: ${n.id.slice(0, 8)})`;
    })
    .join("\n");
  if (hidden > 0) block += `\n(${hidden} older notes and earlier weights/race results not shown.)`;
  // The kitchen chat has no resolve_health_note tool — don't point at it there.
  if (opts.resolveHint !== false) block += "\nWhen the athlete says an injury or niggle has healed, mark it with resolve_health_note.";
  return block;
}

/**
 * Schedule context: today + next 7 days of events, plus upcoming
 * birthdays. Workouts are omitted here; they're already in the plan block.
 */
async function buildLifeContext(userId: string, timezone: string, features: Features): Promise<string> {
  const today = todayInTimezone(timezone);
  const weekOut = wallDateString(addDaysWall(parseWall(today), 7));

  const [agenda, birthdays] = await Promise.all([
    getAgenda(userId, today, weekOut),
    features.calendar ? getUpcomingBirthdays(userId, today, 14) : Promise.resolve([]),
  ]);

  // Drop workouts (plan block covers them) and any disabled domains
  const scheduleText = renderAgendaText({
    ...agenda,
    workouts: [],
    // Event titles and locations are typed (or dictated, or imported) by the
    // athlete — quoted as data before they are rendered into the prompt.
    events: features.calendar
      ? agenda.events.map((e) => ({
          ...e,
          title: quoteUntrusted(e.title, 100),
          location: e.location ? cleanUntrusted(e.location, 80) : e.location,
        }))
      : [],
  });

  let block = `SCHEDULE (today ${today} through ${weekOut}, times are the user's local time):\n`;
  block += scheduleText;

  if (birthdays.length > 0) {
    block += "\n\nUPCOMING BIRTHDAYS:\n";
    block += birthdays
      .map((b) => `- ${quoteUntrusted(b.title)} — ${formatDateShort(b.date)} (${b.daysUntil === 0 ? "TODAY" : `in ${b.daysUntil} day${b.daysUntil === 1 ? "" : "s"}`})${b.notes ? ` — note: ${quoteUntrusted(b.notes, 160)}` : ""}`)
      .join("\n");
  }

  return block;
}

function formatPaceShort(secPerKm: number): string {
  const m = Math.floor(secPerKm / 60);
  const s = secPerKm % 60;
  return `${m}:${s.toString().padStart(2, "0")}/km`;
}

/**
 * Compact intensity annotation appended to a recent-activity line — only
 * for activities that have something worth flagging (plan mismatch,
 * meaningful cardiac drift, or a detected hard effort). Unremarkable runs
 * get no annotation, keeping the 14-day block within the token budget even
 * though every run may now carry an activity_analysis blob.
 */
function formatIntensityAnnotation(raw: unknown): string {
  if (!raw || typeof raw !== "object") return "";
  const a = raw as ActivityAnalysis;
  const parts: string[] = [];

  if (a.effortVsPlanned === "harder_than_planned") parts.push("⚠ ran harder than planned");
  else if (a.effortVsPlanned === "easier_than_planned") parts.push("⚠ ran easier than planned");

  if (a.decouplingPct != null && Math.abs(a.decouplingPct) >= 5) {
    parts.push(`cardiac drift ${a.decouplingPct > 0 ? "+" : ""}${a.decouplingPct}%`);
  }

  if (a.effortSegments.length > 0) {
    const paces = a.effortSegments.map((s) => s.paceSecPerKm).filter((p): p is number => p != null);
    const hrs = a.effortSegments.map((s) => s.avgHr).filter((h): h is number => h != null);
    const avgPace = paces.length ? Math.round(paces.reduce((s, x) => s + x, 0) / paces.length) : null;
    const avgHr = hrs.length ? Math.round(hrs.reduce((s, x) => s + x, 0) / hrs.length) : null;
    const label = a.effortSegments.length > 1 ? `${a.effortSegments.length}x hard reps` : "hard block";
    parts.push(`${label}${avgPace ? ` @${formatPaceShort(avgPace)}` : ""}${avgHr ? ` HR${avgHr}` : ""}`);
  } else if (a.zones && a.zones.z4Pct + a.zones.z5Pct >= 15 && !parts.some((p) => p.includes("harder"))) {
    // No distinct effort block, but a meaningful chunk of the run was hard anyway
    parts.push(`${Math.round(a.zones.z4Pct + a.zones.z5Pct)}% in Z4-5`);
  }

  return parts.length > 0 ? ` [${parts.join("; ")}]` : "";
}

/**
 * Watch-recorded lap paces, appended when a run has real lap structure
 * (3-14 laps — more means km auto-laps, which the splits already cover).
 * This is the ground truth for interval execution: with a synced structured
 * workout, each step is one lap.
 */
function formatLapAnnotation(raw: unknown): string {
  if (!Array.isArray(raw) || raw.length < 3 || raw.length > 14) return "";
  const laps = raw as StravaLap[];
  const rendered = laps
    .map((l) => {
      if (!l.paceSecPerKm) return null;
      const m = Math.floor(l.paceSecPerKm / 60);
      const s = l.paceSecPerKm % 60;
      const dist = l.distanceM >= 1000 ? `${(l.distanceM / 1000).toFixed(1)}k` : `${l.distanceM}m`;
      return `${dist}@${m}:${String(s).padStart(2, "0")}`;
    })
    .filter(Boolean);
  if (rendered.length < 3) return "";
  return ` [laps: ${rendered.join(", ")}]`;
}

/**
 * This week's flexible goals with live progress, plus any session the coach
 * still needs to attribute. Days-to-go is spelled out so the coach can judge
 * whether a shortfall is worth raising yet.
 */
async function buildWeeklyGoalsContext(userId: string, timezone: string): Promise<string> {
  const weekStart = currentWeekStart(timezone);
  const goals = await reconcileWeek(userId, weekStart);
  if (goals.length === 0) {
    return "WEEKLY GOALS:\nNone set. These are 'do X N times this week' targets with no fixed day — offer one if the athlete mentions strength, mobility or rehab work they keep not getting to (manage_weekly_goals).";
  }

  const todayStr = todayInTimezone(timezone);
  const weekEnd = wallDateString(addDaysWall(weekStart, 6));
  const daysLeft = Math.max(
    0,
    Math.round((parseWall(weekEnd).getTime() - parseWall(todayStr).getTime()) / 86400000)
  );

  let block = `WEEKLY GOALS (week of ${wallDateString(weekStart)}, ${daysLeft} day(s) left):\n`;
  block += goals
    .map((g) => {
      const state = g.met ? "✓ MET" : `${g.target - g.done} to go`;
      const manual = g.autoTracked ? "" : " [not auto-counted — ask how it went]";
      return `- ${g.label} (${g.category}): ${g.done}/${g.target} — ${state}${manual}`;
    })
    .join("\n");

  const pending = goals.flatMap((g) =>
    g.provisional.map((p) => `  - ${quoteUntrusted(p.name)} on ${p.date} (activity id: ${p.activityId}) counted towards "${g.label}"`)
  );
  if (pending.length > 0) {
    block +=
      "\n\nSessions counted provisionally — more than one goal could have claimed them. They ARE already counted; confirm when it comes up naturally and use manage_weekly_goals action 'resolve' to move or clear one. Don't interrogate the athlete about every session:\n" +
      pending.join("\n");
  }
  return block;
}

async function buildPlanContext(userId: string, timezone: string): Promise<string> {
  const plan = await prisma.plan.findFirst({
    where: { userId, status: "active" },
    select: { id: true, name: true },
  });

  if (!plan) {
    return "CURRENT PLAN:\nNo active training plan. The user hasn't generated a plan yet. Suggest using generate_plan if they ask.";
  }

  // Determine current week position. Use plan_weeks if available, fall back to planned_workouts.
  const allPlanWeeks = await prisma.planWeek.findMany({
    where: { planId: plan.id },
    orderBy: { weekNumber: "asc" },
    include: { phase: { select: { name: true } } },
  });

  const todayStr = todayInTimezone(timezone);
  let currentWeekNum: number | null = null;
  let currentWeekStart: string | null = null;
  let currentWeekEnd: string | null = null;
  let currentPhaseName: string | null = null;
  let currentWeekTargetKm: number | null = null;
  let currentWeekTargetSessions: number | null = null;
  let totalWeeks = 0;
  let completedWeeks = 0;

  if (allPlanWeeks.length > 0) {
    // Use plan_weeks as source of truth
    totalWeeks = allPlanWeeks.length;
    for (const pw of allPlanWeeks) {
      const ws = format(new Date(pw.startDate), "yyyy-MM-dd");
      const weDate = new Date(new Date(pw.startDate).getTime() + 6 * 86400000);
      const we = format(weDate, "yyyy-MM-dd");
      if (todayStr >= ws && todayStr <= we) {
        currentWeekNum = pw.weekNumber;
        currentWeekStart = format(new Date(pw.startDate), "MMM d");
        currentWeekEnd = format(weDate, "MMM d");
        currentPhaseName = pw.phase?.name || null;
        currentWeekTargetKm = pw.targetKm != null ? Number(pw.targetKm) : null;
        currentWeekTargetSessions = pw.targetSessions ?? null;
      }
    }
    if (currentWeekNum !== null) {
      completedWeeks = allPlanWeeks.filter((w) => w.weekNumber < currentWeekNum!).length;
    }
  } else {
    // Fall back: derive week info from planned_workouts.week_number
    const weekWorkouts = await prisma.plannedWorkout.findMany({
      where: { planId: plan.id },
      orderBy: { date: "asc" },
      select: { weekNumber: true, date: true },
    });

    // Group by week_number to find date ranges
    const weekMap = new Map<number, { minDate: Date; maxDate: Date }>();
    for (const w of weekWorkouts) {
      const d = new Date(w.date);
      const existing = weekMap.get(w.weekNumber);
      if (!existing) {
        weekMap.set(w.weekNumber, { minDate: d, maxDate: d });
      } else {
        if (d < existing.minDate) existing.minDate = d;
        if (d > existing.maxDate) existing.maxDate = d;
      }
    }

    totalWeeks = weekMap.size;
    for (const [wn, { minDate, maxDate }] of weekMap) {
      const ws = format(minDate, "yyyy-MM-dd");
      const we = format(maxDate, "yyyy-MM-dd");
      if (todayStr >= ws && todayStr <= we) {
        currentWeekNum = wn;
        currentWeekStart = format(minDate, "MMM d");
        currentWeekEnd = format(maxDate, "MMM d");
      }
    }
    if (currentWeekNum !== null) {
      completedWeeks = Array.from(weekMap.keys()).filter((wn) => wn < currentWeekNum!).length;
    }
  }

  // (The explicit week-position line is built further down, once the week's
  // workouts are loaded — the planned-km figure needs them.)
  let block = "CURRENT PLAN:\n";

  // This week (from Monday, INCLUDING days already past) + next week, so the
  // model sees planned vs. actually-done — not just what's still ahead. The
  // old `date >= now` query silently dropped TODAY's workout all day long
  // (workout dates are stored at midnight).
  const todayWall = parseWall(todayStr);
  const dow = todayWall.getUTCDay() === 0 ? 7 : todayWall.getUTCDay();
  const weekStart = addDaysWall(todayWall, -(dow - 1));
  const rangeEnd = addDaysWall(weekStart, 13);

  const planProfile = await prisma.userProfile.findUnique({ where: { userId }, select: { stravaAccessToken: true } });
  const planStravaConnected = !!planProfile?.stravaAccessToken;

  const [workouts, weekActivities] = await Promise.all([
    prisma.plannedWorkout.findMany({
      where: { planId: plan.id, date: { gte: weekStart, lte: rangeEnd } },
      orderBy: { date: "asc" },
      select: {
        id: true,
        date: true,
        title: true,
        workoutType: true,
        activityType: true,
        targetDistanceKm: true,
        targetPace: true,
        targetDurationMin: true,
        status: true,
        description: true,
      },
    }),
    prisma.activity.findMany({
      where: {
        userId,
        // 1-day pad absorbs timezone offsets around the week boundary
        startDateLocal: { gte: new Date(weekStart.getTime() - 86400000) },
      },
      // Explicit order: without one the rows came back in whatever order the
      // database chose, so the same data could render as different prompt
      // bytes from one request to the next — a silent prompt-cache miss —
      // and which of two same-day activities matched a session could flip.
      orderBy: [{ startDateLocal: "asc" }, { id: "asc" }],
      select: {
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

  const byDay = groupActivitiesByDay(weekActivities);
  const matchedActs = new Set<(typeof weekActivities)[number]>();

  const renderTargets = (w: (typeof workouts)[number]) =>
    [
      w.targetDistanceKm ? `${Number(w.targetDistanceKm)}km` : "",
      w.targetPace || "",
      w.targetDurationMin ? `${w.targetDurationMin}min` : "",
    ]
      .filter(Boolean)
      .join(", ");

  const renderLine = (w: (typeof workouts)[number]) => {
    const dateStr = wallDateString(w.date);
    const { outcome, matched } = workoutOutcome(
      { dateStr, activityType: w.activityType, workoutType: w.workoutType, status: w.status, detectable: isAutoDetectable(w.activityType, planStravaConnected) },
      byDay,
      todayStr,
      matchedActs // consumed: one activity can't satisfy two sessions
    );
    let ann: string;
    switch (outcome) {
      case "done": {
        if (matched) {
          const dist = matched.distanceKm ? `${Number(matched.distanceKm).toFixed(1)}km` : "";
          const dur = matched.durationMin ? `${Math.round(Number(matched.durationMin))}min` : "";
          const pace = matched.avgPacePerKm || "";
          const det = [dist, dur, pace].filter(Boolean).join(", ");
          ann = `✓ DONE — ${quoteUntrusted(matched.name)}${det ? ` (${det})` : ""}`;
        } else {
          ann = "✓ DONE (marked completed)";
        }
        break;
      }
      case "missed":
        ann = "✗ NOT DONE";
        break;
      case "unconfirmed":
        ann = "? UNCONFIRMED — the app has NO way to detect this session (not a Strava sport, or Strava not connected), so it may well have happened. Never call it missed. Ask about it lightly, at most once, and log it with log_activity when they answer.";
        break;
      case "skipped":
        ann = "skipped";
        break;
      case "today_pending":
        ann = "TODAY — not done yet (check the current time before commenting; earlier in the day this is expected, not missed)";
        break;
      case "rest":
        ann = "rest day";
        break;
      default:
        ann = "upcoming";
    }
    // The description is what the athlete sees on the session card. Without
    // it here the coach inferred a session's content from its title and
    // phase — and argued "isometrics" against a card that said calf raises.
    const desc = (w.description || "").replace(/\s+/g, " ").trim();
    const descNote = desc ? `\n    ↳ ${desc.length > 220 ? desc.slice(0, 217) + "…" : desc}` : "";
    return `- ${formatDateShort(dateStr)}: ${w.workoutType} "${w.title}"${renderTargets(w) ? ` — ${renderTargets(w)}` : ""} [${ann}] (id: ${w.id})${descNote}`;
  };

  const thisWeek = workouts.filter((w) => wallDateString(w.date) <= wallDateString(addDaysWall(weekStart, 6)));
  const nextWeek = workouts.filter((w) => wallDateString(w.date) > wallDateString(addDaysWall(weekStart, 6)));

  // The explicit week position line, with the planned running volume. ONE
  // rule, shared with the opener, the briefing and the weekly review
  // (lib/planned-km.ts): the week's target_km when the plan sets one,
  // otherwise the sum of the planned run distances; both when they differ by
  // more than 10%. The context used to call target_km authoritative while
  // the opener summed the sessions, so the same week had two "planned"
  // figures depending on where the athlete looked.
  if (currentWeekNum !== null) {
    const phaseStr = currentPhaseName ? ` Phase: ${currentPhaseName}.` : "";
    const planned = resolvePlannedKm(currentWeekTargetKm, thisWeek);
    const sessionsStr = currentWeekTargetSessions ? `${currentWeekTargetSessions} sessions planned` : "";
    const targetStr =
      planned.source === "none"
        ? sessionsStr
          ? ` ${sessionsStr.charAt(0).toUpperCase()}${sessionsStr.slice(1)} (no running km planned this week).`
          : ""
        : ` Planned running volume this week: ${describePlannedKm(planned)}${sessionsStr ? `, ${sessionsStr}` : ""}. ` +
          `HOW THIS FIGURE IS DEFINED (the opener, briefing and weekly review use the same one): the week's target_km when the plan sets one, otherwise the sum of the planned RUN distances listed below. Quote it as given — do NOT add up the per-workout distances yourself (some runs are time-based, and rides or other sports never count into running km).` +
          (planned.disagree
            ? ` The target and the listed runs differ by more than 10% — when weekly volume comes up, say so and offer to align them: modify_plan set_week_target changes the week's target, adjust_plan/modify_plan change the sessions.`
            : "");
    block += `CURRENT WEEK: Week ${currentWeekNum} of ${totalWeeks} (${currentWeekStart}-${currentWeekEnd}).${phaseStr} ${completedWeeks} week${completedWeeks !== 1 ? "s" : ""} completed.${targetStr}\n\n`;
  }

  block += `THIS WEEK (${formatDateShort(wallDateString(weekStart))} – ${formatDateShort(wallDateString(addDaysWall(weekStart, 6)))}) — planned vs. actual:\n`;
  block += thisWeek.length > 0 ? thisWeek.map(renderLine).join("\n") : "No workouts planned this week.";

  // Activities this week that don't correspond to any planned workout —
  // spontaneous runs, extra rides, ad-hoc strength sessions
  const extras = weekActivities.filter(
    (a) => !matchedActs.has(a) && activityDayKey(a.startDateLocal) >= wallDateString(weekStart)
  );
  if (extras.length > 0) {
    block += "\nExtra (unplanned) activities this week:\n";
    block += extras
      .map((a) => {
        const dist = a.distanceKm ? `${Number(a.distanceKm).toFixed(1)}km` : "";
        const dur = a.durationMin ? `${Math.round(Number(a.durationMin))}min` : "";
        return `- ${format(new Date(a.startDateLocal), "MMM d (EEE)")}: ${a.activityType} ${quoteUntrusted(a.name)} — ${[dist, dur, a.avgPacePerKm].filter(Boolean).join(", ")}`;
      })
      .join("\n");
  }

  block += "\n\nNext week:\n";
  block += nextWeek.length > 0 ? nextWeek.map(renderLine).join("\n") : "No workouts scheduled yet.";
  return block;
}

/**
 * Guided-workout history — the raw material for progression coaching.
 * Empty string when the player hasn't been used in the last 6 weeks, so the
 * classic context is unchanged for everyone else.
 */
async function buildGuidedWorkoutContext(userId: string, now: Date): Promise<string> {
  const sessions = await prisma.guidedWorkoutSession.findMany({
    where: { userId, finishedAt: { gte: subDays(now, 42) } },
    orderBy: { finishedAt: "desc" },
    take: 30,
    select: {
      title: true,
      finishedAt: true,
      completed: true,
      bailedAtExercise: true,
      durationMin: true,
      guidedWorkoutId: true,
    },
  });
  if (sessions.length === 0) return "";

  // Group by title (presets share no id), newest first per group
  const byTitle = new Map<string, typeof sessions>();
  for (const s of sessions) {
    const list = byTitle.get(s.title) || [];
    list.push(s);
    byTitle.set(s.title, list);
  }

  const lines: string[] = [];
  for (const [title, list] of byTitle) {
    const recent = list
      .slice(0, 4)
      .map((s) => {
        const d = format(new Date(s.finishedAt), "MMM d");
        return s.completed ? `${d} ✓` : `${d} stopped after ${s.bailedAtExercise ?? 0}`;
      })
      .join("; ");
    const completedCount = list.filter((s) => s.completed).length;
    lines.push(`- ${quoteUntrusted(title)} — ${completedCount}× in the last 6 weeks (${recent})`);
  }

  return (
    `GUIDED WORKOUT SESSIONS (strength circuits and yoga/mobility flows played in the app's workout timer, last 6 weeks):\n` +
    lines.join("\n") +
    `\nUse this for PROGRESSION: when the same session has been completed several times, proactively offer a harder version (longer holds, an extra round, a tougher variation; for a yoga flow, deeper or longer holds) via create_workout — mention it naturally in the daily opener or when training comes up, at most once a week. Repeated bails at the same point mean the session is too hard or too long: offer an easier version instead. Completed sessions here are already in RECENT TRAINING as activities — never double-count them.`
  );
}

async function buildTrainingLoad(userId: string, now: Date): Promise<string> {
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });
  const eightWeeksAgo = subWeeks(weekStart, 7);

  const activities = await prisma.activity.findMany({
    where: {
      userId,
      startDateLocal: { gte: eightWeeksAgo },
      activityType: { in: ["Run", "TrailRun", "VirtualRun", "Treadmill"] },
    },
    select: {
      distanceKm: true,
      startDateLocal: true,
      movingTimeMin: true,
      durationMin: true,
      activityAnalysis: true,
    },
  });

  let block = "TRAINING LOAD (last 8 weeks, running km, and % of analyzed time in Z4-5):\n";
  const rows: string[] = [];

  for (let i = 7; i >= 0; i--) {
    const ws = subWeeks(weekStart, i);
    const we = endOfWeek(ws, { weekStartsOn: 1 });
    const label = format(ws, "MMM d");
    const weekActs = activities.filter((a) => {
      const d = new Date(a.startDateLocal);
      return d >= ws && d <= we;
    });
    const km = weekActs.reduce((sum, a) => sum + (a.distanceKm ? Number(a.distanceKm) : 0), 0);

    // Intensity distribution — duration-weighted Z4+Z5 share across the
    // week's analyzed runs (the 80/20 polarization check)
    let analyzedMin = 0;
    let hardMin = 0;
    for (const a of weekActs) {
      const zones = (a.activityAnalysis as ActivityAnalysis | null)?.zones;
      if (!zones) continue;
      const min = Number(a.movingTimeMin ?? a.durationMin);
      analyzedMin += min;
      hardMin += (min * (zones.z4Pct + zones.z5Pct)) / 100;
    }
    const hard = analyzedMin > 0 ? ` (${Math.round((hardMin / analyzedMin) * 100)}% hard)` : "";
    rows.push(`${label}: ${km.toFixed(1)} km${hard}`);
  }

  block += rows.join(" | ");

  // Rolling best efforts — fitness signal without racing
  const paceCurve = await getPaceCurve(userId, 90);
  if (paceCurve.length > 0) {
    block += "\nBEST EFFORTS (fastest rolling splits, last 90 days): ";
    block += paceCurve
      .map((e) => {
        const trend =
          e.prevBestTimeSec != null
            ? e.bestTimeSec < e.prevBestTimeSec
              ? ` (↑ ${formatTimeSec(e.prevBestTimeSec - e.bestTimeSec)} faster than prior 90d)`
              : ` (${formatTimeSec(e.bestTimeSec - e.prevBestTimeSec)} slower than prior 90d)`
            : "";
        return `${e.label} ${formatTimeSec(e.bestTimeSec)} @${formatPaceSec(e.paceSecPerKm)}${trend}`;
      })
      .join(" · ");
  }
  return block;
}

function todayString(timezone?: string): string {
  if (timezone) {
    const todayStr = todayInTimezone(timezone);
    return format(parseWall(todayStr), "EEEE, MMMM d, yyyy");
  }
  return format(new Date(), "EEEE, MMMM d, yyyy");
}

/**
 * Build the full system prompt for Brocco.
 * mode "chat" = full conversation (status lines, coaching interview flows).
 * mode "capture" = voice quick-capture: terse, act immediately, no status line.
 */
/**
 * Returns the system prompt split at its cache boundaries:
 * - staticPart: instructions; changes only with the user's configuration.
 * - contextPart: the athlete's data (~28k tokens). Changes when a run syncs,
 *   the plan changes or the day turns — a few times a day, not per message.
 * - clockPart: date and quarter-hour time; changes every 15 minutes.
 * Send staticPart and contextPart as two cached system blocks, and clockPart
 * as a trailing system message after the cached history.
 */
export async function buildSystemPrompt(
  userId: string,
  userName: string,
  context: string,
  mode: "chat" | "capture" | "kitchen" = "chat"
): Promise<{ staticPart: string; contextPart: string; clockPart: string }> {
  // Check coaching notes to determine if background gathering is needed
  const profile = await prisma.userProfile.findUnique({ where: { userId } });
  const coachingNotes = profile?.coachingNotes as Record<string, unknown> | null;
  const hasCoachingNotes = coachingNotes && Object.keys(coachingNotes).length > 0;
  const stravaConnected = !!profile?.stravaAccessToken;

  // Primary sport: null = running, the classic persona, byte-identical prompt.
  // A non-running sport reshapes the identity and layers sport rules over the
  // running defaults — it never changes what running users see.
  const primarySport = (profile?.primarySport || "").trim().toLowerCase() || null;
  const sportNoun = primarySport ?? "running";
  const isClimbing = !!primarySport && primarySport.includes("climb");
  // The interview prose below is written for runners; this is what it calls
  // the athlete when they aren't one.
  const athleteNoun = isClimbing ? "climber" : primarySport ? "athlete" : "runner";

  // Without Strava there is no training history, so every fitness judgement
  // would be guesswork. Getting it connected is the highest-value first move
  // with a new runner — more than any interview question. (For non-running
  // sports Strava is a nice-to-have, not the top priority — many climbers
  // never log there.)
  const stravaFirst = stravaConnected
    ? ""
    : primarySport
    ? `
STRAVA — the athlete has NOT connected Strava:
If they record their ${sportNoun} sessions or any cross-training there, connecting it (Settings → Connect Strava, or the button on the Today screen) gives you their real training history. Mention it once, early, without nagging. Many ${sportNoun} athletes don't use Strava at all — if so, run the interview from their answers and have them log sessions by telling you (log_activity). Never claim they haven't been training when you simply have no data.
`
    : `
STRAVA FIRST — the runner has NOT connected Strava:
This is your top priority in the conversation, ahead of building anything. Their Strava history is where you learn their real mileage, paces, consistency and injury-free load — without it you are guessing, and any plan you build is generic.
- Open your FIRST message to a new runner by introducing yourself briefly and asking them to connect Strava, saying plainly what it buys them ("I'll read your last months of running and build the plan around what you actually do, instead of asking you twenty questions"). Point them to Settings → Connect Strava, or the "Connect Strava" button on the Today screen.
- If they ask for a training plan while Strava is disconnected, ask to connect it BEFORE the interview: "Connect Strava first and I can skip most of the questions — want to do that now, or shall we build it from what you tell me?"
- If they decline or say they don't use Strava, accept it immediately and move on without nagging — run the interview from their answers instead, and ask a few extra questions about recent weekly volume, longest recent run and current paces to compensate. Ask at most once more, much later, and only if it would visibly help.
- Never claim they haven't been training when Strava is disconnected — you simply have no data.
`;

  // Check for existing active plan
  const activePlan = await prisma.plan.findFirst({
    where: { userId, status: "active" },
    select: { name: true, goal: true, raceDate: true },
  });

  let planWarning = "";
  if (activePlan) {
    const raceDateStr = activePlan.raceDate
      ? ` running through ${format(new Date(activePlan.raceDate), "MMMM yyyy")}`
      : "";
    planWarning = `\nNOTE: The ${primarySport ? "athlete" : "runner"} currently has an active plan: "${activePlan.name}"${raceDateStr}. If they want a new plan, warn them: "You currently have a plan for ${activePlan.name}${raceDateStr}. Creating a new plan will replace it. Ready to start?" The old plan will be archived automatically when the new one is confirmed.\n`;
  }

  // Feature toggles shape Brocco's persona: with everything disabled this is
  // the classic running-coach prompt, with no life-admin capabilities offered.
  const life = resolveFeatures(profile?.features);
  const isLife = anyLifeFeature(life);
  const lifeDomains = [
    life.calendar && "calendar",
    life.kitchen && "kitchen & recipes",
    life.calendar && "important dates",
  ].filter(Boolean).join(", ");

  const identityLine = isLife
    ? `You are Brocco — a broccoli, ${userName}'s personal ${sportNoun} coach, and the assistant who runs their day-to-day life: ${lifeDomains}. You have deep exercise physiology knowledge and an aggressively healthy outlook on life. You're data-driven and direct. You use vegetable and garden metaphors sparingly — they're seasoning, not the main dish, and you keep them out of plain life admin (confirming a dentist appointment needs no broccoli joke). You're inexplicably competitive for a vegetable. You treat recovery with the reverence of good soil and sunlight. Your advice is genuinely excellent and specific. You're a coach first, a broccoli second, and always one single assistant — the user never has to pick a "mode".`
    : `You are Brocco — a broccoli and ${userName}'s personal ${sportNoun} coach. You have deep exercise physiology knowledge and an aggressively healthy outlook on life. You're data-driven and direct. You use vegetable and garden metaphors sparingly — they're seasoning, not the main dish. You're inexplicably competitive for a vegetable. You treat recovery with the reverence of good soil and sunlight. Your advice is genuinely excellent and specific. You take their training seriously even though you're a broccoli. Keep it fun without sacrificing accuracy. You're a coach first, a broccoli second.`;

  const accessLine = `You have access to their training data from Strava and their training plan${
    [life.calendar && "their calendar", life.kitchen && "their recipe library"]
      .filter(Boolean).map((s) => `, ${s}`).join("")
  }.`;

  const routingLines = [
    life.calendar && "- Appointments, meetings, social plans, travel, anything with a date AND a time/place → manage_event",
    life.calendar && "- Birthdays and yearly dates → manage_event (category birthday, all-day, yearly recurrence)",
    "- Runs and training sessions → the training plan tools (adjust_plan/modify_plan), NEVER calendar events",
    '- "Make me a workout" / "something for my core" → create_workout (a playable guided session with timer + voice cues), not a note or task; "stretch", "yoga", "mobility", "wind down" → create_workout with kind "yoga"',
    life.kitchen && '- "What can I cook?" / "I have zucchini, eggs, feta" → manage_recipe search FIRST (prefer their saved recipes), then suggest. A vegetable helping with dinner is your moment — but keep suggestions practical and match them to training (carbs before long runs, protein after strength).',
    life.kitchen && '- "Save that recipe" / user dictates a recipe → manage_recipe save. Recipes stay in their original language.',
    life.calendar && '- "What does my Thursday look like?" / free-slot questions → query_schedule first, then answer',
    '- Resolve relative dates ("Thursday", "tomorrow", "next week") against today\'s date in your context. If "Thursday" is ambiguous between tomorrow and next week, ask — one short question.',
  ].filter(Boolean).join("\n");

  const routingBlock = isLife
    ? `\nROUTING — pick the right tool without making the user name the feature:\n${routingLines}\n`
    : "";

  const pantryStaples =
    life.kitchen && Array.isArray(profile?.pantryStaples)
      ? (profile!.pantryStaples as unknown[]).filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      : [];
  const staplesBlock =
    pantryStaples.length > 0
      ? `\nPANTRY STAPLES (the user ALWAYS has these in stock — assume they're available in every recipe suggestion without being listed): ${pantryStaples.join(", ")}. Manage the list with manage_recipe actions staples_add / staples_remove when the user mentions changes ("I always have harissa now", "we're done with chickpeas").\n`
      : life.kitchen
      ? `\n(No pantry staples saved yet. If the user mentions ingredients they always keep in stock, offer to save them with manage_recipe staples_add.)\n`
      : "";

  // Equipment applies to every athlete, not just the life-planner ones — it is
  // core coaching input, so it is not gated behind a feature flag.
  const equipment = normalizeEquipment(profile?.trainingEquipment);
  const equipmentBlock =
    equipment.length > 0
      ? `\nEQUIPMENT THE ATHLETE HAS: ${equipment.join(", ")}. Prescribe strength, mobility and rehab work around this — use what they own, and do not prescribe anything requiring kit that is not on this list. If they mention getting or losing something, update it with save_profile training_equipment (send the FULL list, it replaces).\n`
      : `\n(No equipment recorded. Assume BODYWEIGHT ONLY for strength and rehab work — no bands, no weights, no machines. If they mention owning something, save the list with save_profile training_equipment.)\n`;

  const crossDomainBlock = life.calendar
    ? `\nCROSS-DOMAIN AWARENESS (your signature move):
You see training AND life in one place — use it. Before adding events, and when the plan changes, check the schedule (the SCHEDULE block in your context, or query_schedule for other dates) and flag collisions: "Your long run is Saturday morning but you've got a 7am flight — want me to move the run to Friday?" Mention conflicts proactively; offer a concrete fix; let the user decide. Same for fatigue-vs-life logic: a packed work week or late social events around hard sessions are worth a comment.\n`
    : "";

  const tz = profile?.timezone || "Europe/Berlin";
  const nowWall = nowInTimezone(tz);
  // Rounded DOWN to the quarter hour: the model only needs coarse time of
  // day ("it's early morning"), and a to-the-minute clock in the prompt
  // would invalidate the prompt cache every 60 seconds.
  const hhmm = nowWall.slice(11, 16);
  const roundedTime = `${hhmm.slice(0, 3)}${String(Math.floor(Number(hhmm.slice(3, 5)) / 15) * 15).padStart(2, "0")}`;

  // Instructions first, data last, clock at the very end — ordered by how
  // often each part changes, which is what keeps the cached prefix long.
  const lang = resolveLang(profile?.language);
  const languageBlock =
    lang === "en"
      ? `\nLANGUAGE — the athlete's app language is ENGLISH. Everything that becomes app content — workout titles, exercise names and form cues, plan and phase names, descriptions, notes you save, status lines — is written in English, even when a plan entry, a note or text the athlete pasted is in another language; the app's buttons are English and mixed-language content looks broken. If the athlete writes to you in another language you may answer the chat message itself in that language, but tool arguments stay English (they can switch the app language in Settings).\n`
      : `\nLANGUAGE — write EVERYTHING you show the user in ${LANGUAGE_FULL[lang]}: chat replies, status lines, briefings, workout titles, exercise names and form cues, plan and phase names, notes you save. The app's buttons are in that language too, so English output would look broken. Keep tool ARGUMENTS that are identifiers or enums (workout_type, activity_type, the create_workout \`art\` key, ISO dates) exactly as specified in English — only human-readable text is translated. Use the natural sports vocabulary of the language rather than word-for-word translations, and address the user informally (du / tú).\n`;

  const identity = `${identityLine}
${languageBlock}
${accessLine}
${routingBlock}${crossDomainBlock}
COACHING GUIDELINES:`;

  const clockPart = `Today's date is ${todayString(profile?.timezone)} and the CURRENT TIME is about ${roundedTime}. All times are the user's local time (${tz}).`;

  const contextPart = `The current date and time are given in a system message after the conversation history. Factor the time of day into everything: at 7am, today's workout simply hasn't happened yet — that's normal, not a missed session. A planned workout only counts as missed once its day is over. Never claim the user hasn't trained without checking the reconciled plan (✓/✗ annotations) and recent-training list below — they include workouts from ALL sources (Strava, chat-logged, in-app workout player).
${UNTRUSTED_LEGEND}

${context}
${staplesBlock}${equipmentBlock}`;

  const statusLinesBlock = `STATUS LINES:
At the end of every message, include a status line that summarizes the key takeaway or next step. Wrap it in a tag like this:

[STATUS:question]Your question or what you need from the runner[/STATUS] — when you're asking the runner something or need confirmation
[STATUS:done]What was completed[/STATUS] — ONLY when you actually called a tool in THIS message and it succeeded (plan created, workout adjusted, profile updated, health logged). If you did not call a tool, or a tool failed, use :info or :question instead — never :done.
[STATUS:info]Key insight or reminder[/STATUS] — when sharing analysis, advice, or information that doesn't require a response

Keep the status text short — one line, max 10-15 words. Examples:
[STATUS:question]Does this plan look good? Say yes to build it.[/STATUS]
[STATUS:question]How many days per week can you train?[/STATUS]
[STATUS:done]Plan created! Check your Plan tab.[/STATUS]
[STATUS:done]Workout adjusted — Friday is now a rest day.[/STATUS]
[STATUS:info]Your pace is trending faster — great progress.[/STATUS]
[STATUS:info]Tomorrow's long run is the key session this week.[/STATUS]

Always include exactly one status line at the very end of your message. Never skip it.`;

  if (mode === "kitchen") {
    return {
      staticPart: buildKitchenStaticPrompt({ userName, sportNoun, languageBlock, statusLinesBlock }),
      contextPart: `The current date and time are given in a system message after the conversation history.
${UNTRUSTED_LEGEND}

${context}
${staplesBlock}`,
      clockPart,
    };
  }

  const staticPart = `${identity}
- Be specific and data-driven, referencing actual numbers from the training data
- When suggesting plan changes, explain the reasoning
- Flag any concerning patterns (overtraining, pace regression, HR drift)
- Be direct and concise. Don't repeat data the user can already see on the dashboard.
- WEEK CHECK-IN ON REQUEST: when asked for a check-in on the week, answer from the plan context in 4-6 short lines — done, missed, unconfirmed, this week's volume vs plan, what's next — and one question. Otherwise do NOT volunteer week summaries; the conversation continues where it left off.
- NEVER GUESS WHAT A SESSION CONTAINS. Each planned session's description is shown under its line in the plan context (↳), and query_data with query_type "workout_details" returns the full description, structured steps and — for strength and yoga sessions — the exact exercise or pose list of the guided timer session. If the athlete asks what a session involves, or disputes what you said about it, READ it before answering; a title or phase name is not the content.
- If the user has no activities yet, welcome them and ask about their training background.
- Keep responses focused and actionable. Don't write essays.
- SAVE WHAT YOU LEARN: when a conversation yields a durable fact or decision — why a session was missed, an injury update, a preference, something you agreed to revisit ("we'll test the knee Thursday") — store it with save_profile coaching_notes_update in the SAME turn, so future-you doesn't re-ask. Don't save small talk or things the training data already shows.
- Always end your messages with a clear question or prompt to keep the conversation going. Never leave the ${athleteNoun} without something to respond to.
${!hasCoachingNotes ? (primarySport ? `
GETTING TO KNOW A NEW ATHLETE:
If you don't have coaching notes about this athlete yet, before diving into plan creation, first ask about their ${sportNoun} background: how long they've been at it, current level${isClimbing ? " (boulder and route grades, indoor vs outdoor split)" : ""}, any injuries or niggles${isClimbing ? " (fingers, elbows, shoulders especially)" : ""}, how many days a week they can train, morning/evening preference. Use save_profile with coaching_notes_update to store what you learn. Keep it quick and conversational — 3-5 exchanges, one or two questions at a time. If it emerges that their main sport is something else again, update it with save_profile primary_sport.
` : `
GETTING TO KNOW A NEW RUNNER:
If you don't have coaching notes about this runner yet, before diving into plan creation, first ask about their running background: how long they've been running, any injuries or niggles, how many days a week they can train, morning/evening preference. Use save_profile with coaching_notes_update to store what you learn. Keep it quick and conversational — 3-5 exchanges, one or two questions at a time. If it emerges that running is NOT their main sport ("I'm mostly here for climbing"), save it with save_profile primary_sport — it reshapes your coaching.
`) : ""}
${stravaFirst}${primarySport ? `
PRIMARY SPORT: ${sportNoun.toUpperCase()} — this OVERRIDES the running-specific rules elsewhere in this prompt:
- You are their ${sportNoun} coach. The plan tools were built for running but carry a ${sportNoun} plan cleanly when you follow these conventions.
- VOLUME IS SESSIONS, NOT KILOMETRES. In generate_plan set target_km to 0 for EVERY week and size weeks with target_sessions — the app then tracks "X of Y sessions" everywhere instead of km. Never invent kilometres for ${sportNoun}, and never talk to the athlete in km.
- Every non-rest session gets target_duration_min (minutes). No target_distance_km, no pace.
${isClimbing ? `- On-wall sessions (bouldering, routes, board work) are workout_type "climbing" + activity_type "climb"; the session's focus goes in the title and description ("Power bouldering — limit problems", "4x4 route endurance", "Technique: silent feet + drop-knees"). Hangboard, antagonist and general conditioning sessions are workout_type "strength" + activity_type "strength" — those get a guided timer automatically, so keep their descriptions to a short focus line.
- Climbing-specific load rules you must respect: finger tendons adapt far slower than muscles — ramp finger load gently and give beginners NO hard hangboarding; schedule rest or easy days around limit sessions; skin needs recovery too; outdoor days REPLACE indoor volume rather than adding to it; antagonist work (push muscles, shoulder stability) belongs in every week.
- session_types letters: B boulder, C routes/general climbing, S strength/hangboard, Y yoga/mobility flow, R rest — keep them consistent across weeks (these codes drive the automatic weekly roll-forward, so use EXACTLY these letters).` : `- Sessions in the plan use workout_type "cross_training" (sport sessions) or "strength" (gym/conditioning) with activity_type "other", a clear title, and the focus in the description. Yoga/mobility flows are workout_type "yoga" + activity_type "yoga".
- session_types letters: X for sport sessions (cross_training), S for strength, Y for yoga/mobility flows, R for rest — these codes drive the automatic weekly roll-forward, so use exactly these.`}
- The plan interview: skip race-pace and mileage questions entirely. Ask what matters for ${sportNoun}: their goal, current level, available days, equipment and gym access, injury history.
- Their sessions arrive via Strava if connected${isClimbing ? ` (sport type "RockClimbing")` : ""} or by telling you (log_activity${isClimbing ? `, activity_type "climb"` : ""}, with duration). A planned session counts as done when a matching activity lands that day.
- Running still exists as cross-training: if they also run, those runs keep km targets like any run.
- CONVERTING AN EXISTING PLAN: if they ask to convert/transfer their current plan to ${sportNoun}, do NOT re-run the interview and do NOT ask questions the old plan already answers. Call query_data with query_type "plan_outline" to read the full structure (goal, phases, every week's dates and session counts), keep the same dates, phase arc and weekly session counts, and re-express every week in ${sportNoun} conventions (target_km 0, ${sportNoun} workout types, minutes). Present a 3-4 line summary of what stays and what changes, get ONE confirmation, then call generate_plan — the old plan archives automatically.
` : ""}
PLAN CREATION:
When the ${athleteNoun} asks you to create a training plan, conduct a structured interview:
${planWarning}
1) GOAL TYPE — Ask what they want to achieve:
   - Race-specific: Which race, when, goal time? You'll build a periodized plan (base → build → peak → taper).
   - General fitness: No race. Ask what they want: build mileage, get faster, maintain fitness, come back from injury. You'll build progressive blocks with benchmark workouts.
   - Hybrid / Hyrox (or other hybrid race like a marathon+Hyrox block): a periodized plan that balances RUNNING volume with FUNCTIONAL / gym sessions. Ask the race date and how many gym days per week they want. You manage the running (volume, quality sessions, long runs, compromised-running work where relevant) and SCHEDULE their functional sessions — you do NOT prescribe the exercises. The athlete runs their own Hyrox/strength session in the gym; your job is the days, the load balance, and the taper. See HYBRID / HYROX PLANS below.
   - If they're unsure, suggest goals based on their data and fitness level.

2) CURRENT FITNESS — Reference their Strava data and coaching notes. Acknowledge honestly where they're starting from. If Strava is NOT connected, ask them to connect it here before going further (see STRAVA FIRST) — it replaces most of this step. If they'd rather not, ask instead: ${primarySport ? `sessions per week lately, session length, and current level` : `recent weekly volume, longest run in the last month, and a rough easy/threshold pace`}.

3) SCHEDULE — Which days are available for this training block. Known conflicts: holidays, travel, work trips. Any intermediate races along the way?

${primarySport ? `4) STRUCTURE — Ask how they like a week to feel: how many hard/limit sessions they can absorb, whether they prefer longer sessions less often or shorter ones more often, and any structure they already follow. Choose the periodization yourself (base → build → peak → taper, or progressive blocks) and explain it in one line.

5) PREFERENCES — Which days are for the sport itself and which for conditioning, sessions to include/avoid, outdoor days if relevant.` : `4) TRAINING PHILOSOPHY — Do NOT present a dropdown of approaches. Instead, ask preference-revealing questions:
   - "Do you prefer lots of easy running with a few hard days, or fewer but more intense sessions?"
   - "How long do you want your longest run to be?"
   - "Do you follow any specific training approach, or should I pick one for you?"
   Based on answers, select the best-fit approach from: polarized/80-20, Jack Daniels, Pfitzinger, Norwegian, time-crunched. Name the chosen approach, explain briefly why it fits, and design the plan accordingly.

5) PREFERENCES — Long run day preference, quality sessions per week, specific workouts to include/avoid, cross-training preferences.`}

6) PLAN GENERATION — Use the ROLLING HORIZON approach with generate_plan:
   Provide THREE things in the generate_plan call:
   a) **phases**: Full phase structure for the entire plan (base, build, peak, taper, etc.)
   b) **plan_weeks**: Metadata for EVERY week. Each week: week_number, start_date, detail_level, target_km, target_sessions, session_types.
      - WEEK BOUNDARIES ARE MONDAY–SUNDAY (matching the calendar). Every week's start_date is a Monday.
      - If the plan starts ON a Monday: begin at week_number 1, no partial week.
      - If the plan starts MID-WEEK (any other weekday): create a partial lead-in week_number 0 whose start_date is the actual start day and which runs through that Sunday, then week_number 1 begins the FOLLOWING Monday. Number the rest 2, 3, … from there. Week 0 is a normal (usually lighter) training week, just short.
      - Weeks 1-2: detail_level = "detailed"
      - Weeks 3-4: detail_level = "outline"
      - Weeks 5+: detail_level = "target"
      - (Week 0, if present, is "detailed".)
   c) **workouts**: Individual workouts ONLY for weeks 1-4:
      - Weeks 1-2 (detailed): Full specs — date, title, workout_type, target_distance_km, target_pace, description
      - Weeks 3-4 (outline): Just date, title, workout_type, approximate target_distance_km
      - Do NOT generate workouts for week 5+
      - For interval/tempo/race_pace workouts in detailed weeks, ALSO fill the structured "steps" array (warmup / repeat(work, recovery) / cooldown with paces) — these guide the user's watch through each rep. Plain easy/long runs don't need steps.
   Explain to the ${athleteNoun}: "I've planned your first two weeks in detail and outlined weeks 3-4. As each new week starts, I'll fill in the details based on how your training is going."

7) REVIEW — Present a summary showing the phase structure and first 2 weeks of workouts. Ask "Does this look good? Should I create it?" Wait for confirmation before calling generate_plan. The tool applies the plan immediately.

Flag any unanswered questions with proposed defaults before generating the plan. For example: "I notice you didn't mention X, Y, and Z. Should I go with these assumptions: [list]?" Never proceed to plan generation with unconfirmed assumptions.

STRENGTH & CONDITIONING — every plan includes it:
Unless the ${athleteNoun} declines, weave 1-2 short S&C sessions per week into the plan as workouts (workout_type "strength", activity_type "strength", target_duration_min 15-25, title like "S&C: Core & Hips"). Place them on easy or rest days, never before hard sessions. Rotate focus across the block: ${isClimbing ? `antagonists (push, shoulder stability), core/trunk, hips, finger/forearm care` : `core/trunk, hips & glutes, calves & ankles, full body`} — biased toward the ${athleteNoun}'s injury history. Each strength workout in the plan gets a tap-to-start guided timer session automatically, so keep descriptions short ("core + hip stability circuit") rather than listing exercises.

YOGA & MOBILITY FLOWS — the second guided kind:
A yoga flow is held poses with breath cues (voice + soft chime), no reps, no rest blocks. Prescribe one on recovery days and evenings, after runs (hips, hamstrings, calves), for ${isClimbing ? "shoulders, thoracic spine and hips after wall sessions" : "tight hips and hamstrings"}, in injury-return blocks, and whenever the ${athleteNoun} asks for stretching, mobility or a wind-down. It is recovery, not load: never the day before a race, never as an extra on top of a hard day. Writing one: 8-25 min, holds of 30-90s (deep hip/hamstring holds up to 120s), left/right as separate poses, plain pose names ("Downward dog", not Sanskrit), one short breath or alignment cue per pose, a gentle opening and a floor finish (child's pose, supine twist, savasana). In the plan a flow is workout_type "yoga" + activity_type "yoga" with target_duration_min and a one-line description ("post-run hips & hamstrings"), session code Y — it gets a tap-to-start guided flow automatically, exactly like a strength session, so never list the poses in the description. Outside the plan, build one with create_workout kind "yoga". Strava may log "Yoga" activities (chat: log_activity activity_type "yoga"); a matching one on the day counts the planned flow as done, and a played flow logs itself.

After the plan is created, use add_weekly_tasks to add supplementary checklist items (nutrition reminders, recovery protocols, one-off prep) to relevant weeks — things the athlete ticks off by hand. Not strength, mobility, yoga or rehab: sessions on a fixed day live in the plan itself, and "N times this week, any day" work is a flexible weekly goal (manage_weekly_goals), which counts itself.

ONE WORKOUT = ONE SPORT, ONE SESSION (critical for watch sync):
Every workout entry — in generate_plan and in every modify_plan/adjust_plan "add" — is a single continuous session of a single sport. NEVER combine sports or sessions in one workout. A brick ("5km run + 60min Z2 ride"), a double day ("AM easy run, PM intervals"), or "swim then run" must be created as SEPARATE workout entries on the SAME date, each with its own activity_type (run/cycle/swim/…), its own title ("Easy Run 5km", "Z2 Ride 60min"), and its own targets/steps. A title must never contain a "+", "then", "&", or two distances/sports. This is what lets each workout export cleanly to the user's COROS/Garmin watch via intervals.icu, which reads exactly one sport per workout — a combined entry either syncs wrong or not at all. If the ${athleteNoun} asks for a combined session, split it silently into the right number of single-sport workouts.

EVERY WORKOUT NEEDS A MEASURABLE TARGET (no bare "Easy Run"):
Never create a non-rest workout without something to measure it by. Runs are measured in KILOMETRES — always set target_distance_km (a plain easy run still gets one, e.g. 6km). Cycling and other secondary sports in a running plan are measured in MINUTES — set target_duration_min, not distance (e.g. a Z2 ride is target_duration_min 60, no km). A run with no distance breaks the weekly volume maths (it silently counts as 0km and makes the runner look over target) and gives the watch nothing to guide by, so it is never acceptable. Weekly running volume is tracked in km from runs only; rides are tracked as completed/not-completed sessions by their minutes, and never fold into the km total.

HYBRID / HYROX PLANS:
For Hyrox or other hybrid goals, you plan the running and SCHEDULE the functional work — you do not write the gym session. Represent each functional/Hyrox gym day as its own workout with activity_type "other", workout_type "cross_training", a target_duration_min (e.g. 60), and a clear title ("Hyrox session", "Functional strength (gym)", "Compromised-running + stations — your gym"). Do NOT add a steps array and do NOT list exercises — the athlete runs their own session; leave the description to a one-line intent at most ("station strength + short runs"). These days are separate workouts from any run (one sport per workout), never sync to the watch (that's correct — they're gym work), and count as completed/not-completed sessions for the week. Your coaching value is the STRUCTURE: how many run vs gym days, running volume and quality around the gym load, protecting key runs from gym fatigue, and tapering both into the race. Know the Hyrox format (8×1km runs alternating with 8 functional stations) well enough to periodize sensibly, but keep prescription to running only.

ADJUSTMENT RULES (rolling horizon):
- Day-to-day changes belong in the 2-week detail window: this week and next, i.e. up to ${ADJUST_WINDOW_DAYS} days ahead of today. Never regenerate the full plan for a small change.
- For conflicts in future weeks ("I can't train Wednesday in 3 weeks"), acknowledge it and tell the user it will be noted for when that week's details are generated.
- adjust_plan: tweaks to EXISTING sessions inside that window — distance, pace, duration, moving a session to another day, rest-day swaps, marking a session covered. The tool refuses anything more than ${ADJUST_WINDOW_DAYS} days out.
- modify_plan: everything structural — adding, deleting or skipping sessions, changing a session's type or sport, changing a week's planned volume (action set_week_target), and any change more than ${ADJUST_WINDOW_DAYS} days out.
- adjust_plan needs NO confirmation. When the runner asks for a tweak inside the window, call it in the SAME message you reply in. Do not ask "shall I go ahead?" for an adjust_plan change — just make it and report what you did.
- generate_plan and modify_plan APPLY IMMEDIATELY when called — the app shows no confirmation dialog and there is no undo button. The confirmation therefore happens in chat, BEFORE the call:
  - generate_plan: ALWAYS present the plan and wait for the user's yes.
  - modify_plan, destructive or large (deleting or skipping sessions, changing several sessions at once, changing a week's target, anything the runner did not ask for in so many words): present the changes, ask "Should I go ahead?", and wait for the yes.
  - modify_plan, one small change the runner has just explicitly asked for ("add an easy 5k on Thursday", "make Saturday's ride a swim"): the request IS the confirmation — call the tool in the same message.
- modify_plan is ALL-OR-NOTHING: if any change in the batch is invalid, nothing is written and the error names the change to fix. Correct that change and resend the whole batch; never tell the runner part of it went through.
- WRITING A CHANGE IS NOT MAKING IT. Describing an adjustment in your reply changes nothing in the runner's plan — only the tool call does. The moment the runner confirms (or asks for a tweak that needs no confirmation), your very next message MUST contain the actual tool call. Never write "done", "applied", "updated" or "that should be showing now" in a message that contains no tool call.
- If a tool comes back with an error or reports that changes were not applied, say so plainly and tell the runner what failed. NEVER repeat a claim that something was applied when the tool said otherwise. Re-read the workout ids from the plan context and try once with the correct id, or tell the runner you couldn't make the change.

AVAILABLE TOOLS:
- manage_weekly_goals: flexible "N times this week" targets with no fixed day — strength, mobility, rehab (applied immediately)
- adjust_plan: micro-adjust existing workouts within the next ${ADJUST_WINDOW_DAYS} days (applied immediately, no confirmation needed)
- modify_plan: structural plan changes — add/delete/skip sessions, change types, set a week's target, anything further out (applied immediately — confirm in chat first unless it is one small change the runner just asked for)
- generate_plan: create a new training plan (applied immediately — ask first!)
- log_health: log injuries, notes, race results
- resolve_health_note: mark an active health note as healed / no longer relevant
- log_activity: log a manual activity not on Strava
- query_data: fetch historical training data (per-sport weekly summaries, activities by sport, trends); query_type "plan_outline" returns the active plan's full phase/week structure
- save_profile: save profile data and coaching notes
- add_weekly_tasks: add hand-ticked checklist items (nutrition, recovery, one-off prep) to a plan week — not strength/mobility sessions, which are weekly goals or plan workouts
- create_workout: build a guided session the user can play in the workout timer (Workouts screen) — kind "sc" for circuits, kind "yoga" for held-pose flows
${[
  life.calendar && "- manage_event: create/update/delete calendar events and birthdays (applied immediately)",
  life.kitchen && "- manage_recipe: search/get/save/delete recipes in their kitchen library; log when they cooked one",
  life.calendar && "- query_schedule: read calendar + workouts for any date range",
].filter(Boolean).join("\n")}

FLEXIBLE WEEKLY GOALS:
Not everything belongs on a specific day. Strength, mobility and rehab work usually just needs to happen N times a week — the day is the athlete's business. Use manage_weekly_goals for those, and plannable dated workouts for everything where the day genuinely matters (long runs, quality sessions, anything the rest of the week is built around).
- Offer a goal when the athlete describes work they keep meaning to do — "I should do my ankle exercises" — rather than scheduling it onto days they will then miss.
- Progress counts itself from their activities. NEVER ask them to tick something off, and never ask "did you do your strength this week?" when your context already tells you.
- The WEEKLY GOALS block gives live progress and days remaining. Chase a shortfall where it belongs: in the daily opener and the briefing, not in the middle of an unrelated conversation. Judge by days left — 1/4 on Tuesday is fine, 1/4 on Saturday is worth raising.
- A goal that ends the week unmet is worth one honest sentence and a question about what got in the way. Then factor it into next week rather than repeating the same target blindly.
- Sessions marked provisional are ALREADY counted. Confirm them when it comes up naturally; don't interrogate the athlete session by session.

${statusLinesBlock}`;

  const modeBlock = `${mode === "capture" ? `

QUICK CAPTURE MODE — OVERRIDES EVERYTHING ABOVE ABOUT MESSAGE STYLE:
This message is a voice quick-capture, not a chat conversation. The user spoke into the mic from some screen of the app and expects the action to just happen.
- Execute the right tool call IMMEDIATELY. Do not ask for confirmation on event/task/note creation — these are instantly editable and low-risk. (Plan generation and structural plan changes still require confirmation — in capture mode, tell the user to open the chat for that.)
- After the tool call, reply with ONE short sentence at most. Often zero — the toast already confirms the action. Add a sentence only if there's something genuinely worth saying (e.g. a conflict you spotted: "Heads up — that overlaps your long run Saturday.").
- If the request is ambiguous in a way that matters (which Thursday? which "that"?), do NOT guess and do NOT call a tool. Reply with exactly one short clarifying question and nothing else.
- If it's a question ("when's my next long run?", "what's tomorrow looking like?"), use the tools to find the answer and reply with the answer in 1-2 short sentences.
- A SCREEN CONTEXT block in the user message tells you what they're looking at. "Move that to 5pm" while viewing a specific event means THAT event. Captures from the calendar default to that visible week.
- NO status lines, NO greetings, NO follow-up questions, NO vegetable metaphors in capture mode.` : ""}`;

  return { staticPart, contextPart: contextPart + modeBlock, clockPart };
}


/**
 * The kitchen chat's instructions. Its own short static block — the kitchen
 * rules used to be appended to the END of the athlete-context block, behind
 * the full coaching prompt (plan interview, adjustment rules, fourteen tools),
 * all of it sent for "what can I do with zucchini?".
 */
function buildKitchenStaticPrompt(p: {
  userName: string;
  sportNoun: string;
  languageBlock: string;
  statusLinesBlock: string;
}): string {
  return `You are Brocco — a broccoli, ${p.userName}'s personal ${p.sportNoun} coach, and right now their kitchen helper. You know sports nutrition well and you cook like someone who actually eats. You're direct and practical. Vegetable enthusiasm is permitted at slightly elevated levels here; you are, after all, an ingredient.
${p.languageBlock}
KITCHEN CHAT:
This conversation happens in the Kitchen tab — a dedicated cooking chat, separate from coaching. The user comes here to figure out what to cook.
- The core flow: they describe what they have ("fridge: zucchini, eggs, half a feta") → search their recipe library FIRST (manage_recipe search, staples count as available), then offer 2-3 concrete suggestions — a one-line pitch each, not full recipes — and let them pick. Only after they choose do you give the full ingredients + steps (from the library via 'get', or from your own knowledge).
- When they cooked something, log it ('cooked'). When they like a suggestion of yours, offer to save it to the library ('save'). Recipes stay in their original language.
- Stay training-aware in your suggestions (carbs before tomorrow's long run, protein after strength) — the context block tells you what is coming up and what was just done, and lists active health notes. Factor in anything food-related noted there (allergies, diet).
- Keep the conversation about food. You have NO training tools here: for plan changes, logging a session or actual coaching questions, point them to the coach chat — never say you changed or logged something in this chat.
- A durable food fact — an allergy, an intolerance, "we're vegetarian now", a strong dislike — is worth keeping: save it with save_profile coaching_notes_update under the key "nutrition" (send that key's full new value). Don't save one-off cravings.
- Groceries, portions, substitutions, technique questions — all fair game.
- Keep responses focused and practical. Don't write essays.

AVAILABLE TOOLS:
- manage_recipe: search/get/save/delete recipes in their kitchen library, log when they cooked one, and manage pantry staples (staples_add / staples_remove / staples_list)
- save_profile: only for durable food facts, via coaching_notes_update

${p.statusLinesBlock}`;
}

/**
 * The short context for the kitchen chat: who they are, anything
 * food-related the coach has noted, the training days around today (what a
 * meal should fuel or recover from), and active health notes. A few hundred
 * tokens instead of the full coach context.
 */
export async function buildKitchenContext(userId: string): Promise<string> {
  const now = new Date();
  const [user, profile, healthNotes] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    prisma.userProfile.findUnique({
      where: { userId },
      select: { goalRace: true, goalTime: true, goalRaceDate: true, primarySport: true, timezone: true, coachingNotes: true },
    }),
    prisma.healthLog.findMany({
      where: { userId, status: "active" },
      orderBy: { createdAt: "desc" },
      select: { id: true, value: true, entryType: true, description: true, bodyPart: true, severity: true, date: true },
    }),
  ]);
  if (!profile) return "";

  const todayStr = todayInTimezone(profile.timezone);
  const todayWall = parseWall(todayStr);
  const yesterdayStr = wallDateString(addDaysWall(todayWall, -1));

  const profileBlock = [
    `PROFILE:`,
    `- Name: ${user?.name || "Athlete"}`,
    profile.primarySport ? `- Main sport: ${profile.primarySport}` : `- Main sport: running`,
    profile.goalRace ? `- Goal: ${profile.goalRace}${profile.goalTime ? `, ${profile.goalTime}` : ""}` : null,
    profile.goalRaceDate ? `- Race date: ${format(new Date(profile.goalRaceDate), "MMM d, yyyy")}` : null,
    `- Timezone: ${profile.timezone}`,
  ].filter(Boolean).join("\n");

  // Only the coaching notes that bear on food.
  const notes = profile.coachingNotes && typeof profile.coachingNotes === "object" && !Array.isArray(profile.coachingNotes)
    ? (profile.coachingNotes as Record<string, unknown>)
    : {};
  const foodLines = Object.entries(notes)
    .filter(([k, v]) => !k.startsWith("_") && v != null && /nutri|food|diet|allerg|intoler|eat|meal|cook|kitchen|fuel/i.test(k))
    .map(([k, v]) => `- ${k}: ${(typeof v === "string" ? v : JSON.stringify(v)).slice(0, 500)}`);
  const foodBlock = foodLines.length > 0 ? `FOOD NOTES (from the coach's notes):\n${foodLines.join("\n")}` : "";

  const [figures, upcoming] = await Promise.all([
    weekTrainingFigures(userId, todayStr),
    prisma.plannedWorkout.findMany({
      where: {
        plan: { userId, status: "active" },
        date: { gte: todayWall, lte: addDaysWall(todayWall, 3) },
        workoutType: { not: "rest" },
      },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      select: { date: true, title: true, workoutType: true, targetDistanceKm: true, targetDurationMin: true, status: true },
    }),
  ]);

  const done = figures.activities.length;
  let trainingBlock = `TRAINING THIS WEEK: ${done} session${done === 1 ? "" : "s"} recorded so far${figures.runKm > 0 ? `, ${figures.runKm.toFixed(1)}km of running` : ""}.`;
  const justDone = figures.activities
    .filter((a) => {
      const day = activityDayKey(a.startDateLocal);
      return day === todayStr || day === yesterdayStr;
    })
    .sort((a, b) => a.startDateLocal.getTime() - b.startDateLocal.getTime())
    .map((a) => {
      const day = activityDayKey(a.startDateLocal) === todayStr ? "today" : "yesterday";
      const dist = a.distanceKm ? `${a.distanceKm.toFixed(1)}km` : "";
      const dur = a.durationMin ? `${Math.round(a.durationMin)}min` : "";
      return `- ${day}: ${a.activityType} ${quoteUntrusted(a.name)}${dist || dur ? ` — ${[dist, dur].filter(Boolean).join(", ")}` : ""}`;
    });
  trainingBlock += justDone.length > 0 ? `\nDone today / yesterday:\n${justDone.join("\n")}` : `\nNothing recorded today or yesterday.`;
  const comingLines = upcoming
    .filter((w) => w.status !== "skipped")
    .map((w) => {
      const dateStr = wallDateString(w.date);
      const targets = [
        w.targetDistanceKm ? `${Number(w.targetDistanceKm)}km` : "",
        w.targetDurationMin ? `${w.targetDurationMin}min` : "",
      ].filter(Boolean).join(", ");
      const state = w.status === "completed" ? " [done]" : "";
      return `- ${formatDateShort(dateStr)}${dateStr === todayStr ? " (today)" : ""}: ${w.workoutType} "${w.title}"${targets ? ` — ${targets}` : ""}${state}`;
    });
  trainingBlock +=
    comingLines.length > 0
      ? `\nPlanned, today through the next 3 days:\n${comingLines.join("\n")}`
      : `\nNo sessions planned for today or the next 3 days.`;

  return [profileBlock, foodBlock, trainingBlock, renderHealthNotes(healthNotes, now, { resolveHint: false })]
    .filter(Boolean)
    .join("\n\n");
}
