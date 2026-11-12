import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import Anthropic from "@anthropic-ai/sdk";
import { buildCoachContext } from "@/lib/coach-context";
import { format } from "date-fns";
import { todayInTimezone, parseWall, addDaysWall, wallDateString } from "@/lib/schedule";
import { syncWorkoutsInBackground } from "@/lib/intervals-icu";
import { COACH_MODEL } from "@/lib/models";
import { resolveLang, LANGUAGE_FULL } from "@/lib/i18n";
import { sanitizeGeneratedWeek, WORKOUT_TYPES, ACTIVITY_KINDS } from "@/lib/plan-changes";

/** A promotion lease older than this is considered abandoned and may be re-claimed. */
const LEASE_STALE_MS = 10 * 60 * 1000;
/**
 * After a FAILED generation the week is not retried for this long. The lease
 * used to be released at once, so with the model down (or returning junk for
 * one week) every page load that triggers promotion paid for a full
 * generation call again.
 */
const FAILURE_BACKOFF_MS = 30 * 60 * 1000;

const anthropic = new Anthropic();

/** Monday of the week containing the given "yyyy-MM-dd" date, as a UTC-anchored Date (server-TZ independent). */
function mondayOf(dateStr: string): Date {
  const d = parseWall(dateStr);
  const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  return addDaysWall(d, -(dow - 1));
}

/**
 * Promote outline weeks to detailed and shift the rolling window forward.
 * Called on first visit each week or via cron.
 *
 * Logic:
 * 1. Find outline weeks whose start_date is within the next 7 days
 * 2. Promote them to 'detailed': generate full workout specs via the coach model
 * 3. Find the next 'target' week and promote it to 'outline'
 * 4. Update actual_km on past weeks
 */
export async function promoteWeekDetails(userId: string): Promise<{ promoted: number }> {
  const plan = await prisma.plan.findFirst({
    where: { userId, status: "active" },
    select: { id: true, name: true, goal: true },
  });

  if (!plan) return { promoted: 0 };

  // Week boundaries in the USER's timezone — a Monday-00:30-Berlin visit on a
  // UTC server must not compute the previous week's Monday.
  const profileForTz = await prisma.userProfile.findUnique({
    where: { userId },
    select: { timezone: true },
  });
  const today = todayInTimezone(profileForTz?.timezone || "Europe/Berlin");
  const thisMonday = mondayOf(today);
  const nextMonday = addDaysWall(thisMonday, 7);

  // Find outline weeks that should be promoted to detailed
  // (start_date is this week or next week)
  // Only this week and next. With no lower bound, coming back after a break
  // regenerated every PAST outline week — wiping what had actually been done.
  const outlineWeeks = await prisma.planWeek.findMany({
    where: {
      planId: plan.id,
      detailLevel: "outline",
      startDate: { gte: thisMonday, lte: addDaysWall(nextMonday, 6) },
    },
    orderBy: { weekNumber: "asc" },
    include: { phase: { select: { name: true } } },
  });

  // NOT an early return: the target→outline refill and the actualKm
  // backfill below must run even when there is nothing to promote, or a plan
  // generated with no outline weeks stalls forever at week 2.
  const context = outlineWeeks.length > 0 ? await buildCoachContext(userId) : "";
  const todayWall = parseWall(today);

  // The generation prompt used to be a hard-coded English running coach —
  // a climber's or cyclist's outline weeks rolled forward as runs with km.
  const promoProfile = await prisma.userProfile.findUnique({
    where: { userId },
    select: { primarySport: true, language: true },
  });
  const sport = (promoProfile?.primarySport || "").trim().toLowerCase() || null;
  const lang = resolveLang(promoProfile?.language);
  const isClimbing = !!sport && sport.includes("climb");
  const coachIntro = sport
    ? `You are Brocco, a ${sport} coach.`
    : "You are Brocco, a running coach.";
  const sportRules = sport
    ? `
PRIMARY SPORT: ${sport.toUpperCase()}. Volume is SESSIONS and MINUTES, never kilometres: every non-rest session gets target_duration_min and NO target_distance_km and NO target_pace. ${isClimbing ? 'On-wall sessions are workout_type "climbing" with activity_type "climb" (put the focus in the title: "Power bouldering", "4x4 route endurance"); hangboard, antagonist and conditioning are workout_type "strength" with activity_type "strength". Finger load ramps slowly; rest around limit sessions; outdoor days replace indoor volume.' : 'Sport sessions are workout_type "cross_training" with activity_type "other"; gym/conditioning are workout_type "strength" with activity_type "strength".'} If the athlete also runs, those runs keep km targets like any run.`
    : "";
  const languageLine = lang === "en" ? "" : `
LANGUAGE: write every title and description in ${LANGUAGE_FULL[lang]}. Keep workout_type, activity_type and dates exactly as specified in English.`;

  let promoted = 0;

  for (const week of outlineWeeks) {
    // Atomic claim BEFORE the slow model call so a concurrent request
    // (second tab/device) skips instead of promoting the same week twice.
    // A lease, not a level flip: flipping outline→detailed before the
    // generation call meant a crash mid-generation left the week "detailed"
    // with placeholder rows forever. A stale lease (>10 min) is reclaimable.
    const staleBefore = new Date(Date.now() - LEASE_STALE_MS);
    const claim = await prisma.planWeek.updateMany({
      where: {
        id: week.id,
        detailLevel: "outline",
        OR: [{ promotionClaimedAt: null }, { promotionClaimedAt: { lt: staleBefore } }],
      },
      data: { promotionClaimedAt: new Date() },
    });
    if (claim.count === 0) continue; // another request holds the lease

    const weekStart = format(new Date(week.startDate), "yyyy-MM-dd");
    const sessionTypes = (week.sessionTypes as string[]) || [];
    const phaseName = week.phase?.name || "Training";

    // Generate detailed workouts for this week with the coach model
    try {
      const response = await anthropic.messages
        .stream({
          model: COACH_MODEL,
          // The model thinks by default; a week of workout JSON plus thinking
          // needs headroom (streaming, so the ceiling is free).
          max_tokens: 16000,
          system: `${coachIntro} Generate detailed workouts for one week of a training plan. Return ONLY a JSON array of workout objects. No other text.${sportRules}${languageLine}

Plan: ${plan.name} (${plan.goal})
Phase: ${phaseName}
Week ${week.weekNumber}, starting ${weekStart}
Target: ~${week.targetKm || 0}km, ${week.targetSessions || 0} sessions
Session types: ${sessionTypes.join(", ") || "mixed"}
${week.notes ? `Notes: ${week.notes}` : ""}

${context}

Each workout object must have: date (ISO), title, workout_type (${WORKOUT_TYPES.join("/")}), activity_type (${ACTIVITY_KINDS.join("/")}), ${sport ? "target_duration_min (number)" : 'target_distance_km (number) for runs, target_pace (string like "5:00-5:15/km")'}, description (string with warm-up, main set, cool-down details). For interval/tempo/race_pace workouts ALSO include steps: an array of structured steps for the watch — [{kind:"warmup",duration_min,pace},{kind:"repeat",times,steps:[{kind:"work",distance_km,pace},{kind:"recovery",duration_min,pace}]},{kind:"cooldown",duration_min,pace}] with pace like "4:25-4:35/km". Omit steps for easy/long/recovery runs.

Generate one workout per day (Mon-Sun). Include rest days. Unless the week is a race or taper week, include 1-2 short S&C sessions (workout_type "strength", activity_type "strength", target_duration_min 15-25, title like "S&C: Core & Hips", short description like "core + hip stability circuit") on easy or rest days, never the day before a hard session — these get a guided timer session in the app automatically. A session code "Y" is a yoga/mobility flow: workout_type "yoga", activity_type "yoga", target_duration_min 10-25, title like "Yoga: post-run hips", a one-line description ("hips + hamstrings wind-down") — it gets a guided held-pose flow in the app automatically too, so never list poses.`,
          messages: [{ role: "user", content: "Generate the detailed workouts for this week as a JSON array." }],
        })
        .finalMessage();

      // find(), not content[0] — with thinking enabled the first block is a
      // thinking block and content[0] silently misses the JSON.
      const textBlock = response.content.find((b) => b.type === "text");
      const text = textBlock && textBlock.type === "text" ? textBlock.text : "";
      // Extract JSON array from response
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (!jsonMatch) throw new Error("No JSON array in generation response");

      // Validated before anything is written: every row must fall inside
      // THIS week and carry real enum values. One workout dated into the
      // neighbouring week, or typed "intervals", used to either land in the
      // wrong week's view or throw inside the transaction and fail the whole
      // promotion — again on every later trigger. Bad rows are repaired
      // where the intent is obvious and dropped otherwise.
      const cleaned = sanitizeGeneratedWeek(JSON.parse(jsonMatch[0]), weekStart);
      if (cleaned.dropped.length > 0 || cleaned.repaired.length > 0) {
        console.warn(
          `[promote-weeks] week ${week.weekNumber}: dropped ${cleaned.dropped.length} row(s) [${cleaned.dropped.join("; ")}], ` +
            `repaired ${cleaned.repaired.length} [${cleaned.repaired.join("; ")}]`
        );
      }
      const generatedWorkouts = cleaned.workouts;

      if (generatedWorkouts.length === 0) throw new Error("Generation returned no usable workouts for this week");

      // Merge, never replace. Sessions that already happened, were skipped,
      // were adjusted by hand, or whose day has passed are kept exactly as
      // they are; only future rows that are still plain "planned" get swapped
      // for the detailed generation. (The old deleteMany on the whole week
      // erased Monday's completed run on a Wednesday promotion.)
      const kept = await prisma.plannedWorkout.findMany({
        where: {
          planId: plan.id,
          weekNumber: week.weekNumber,
          OR: [{ status: { not: "planned" } }, { date: { lt: todayWall } }],
        },
        select: { date: true },
      });
      const keptDays = new Set(kept.map((k) => wallDateString(k.date)));
      const fresh = generatedWorkouts.filter((w) => !keptDays.has(w.date));

      // Carry ids through. Guided timer sessions, adjustment logs and the
      // watch calendar are all keyed by planned_workout id; delete-and-recreate
      // orphaned every one of them and regenerated each strength session (a
      // second model call per week). Rows on the same day are updated in place;
      // only genuinely new sessions are created and genuinely gone ones deleted.
      const reusable = await prisma.plannedWorkout.findMany({
        where: { planId: plan.id, weekNumber: week.weekNumber, status: "planned", date: { gte: todayWall } },
        orderBy: { date: "asc" },
        select: { id: true, date: true },
      });
      const pool = new Map<string, string[]>();
      for (const r of reusable) {
        const k = wallDateString(r.date);
        pool.set(k, [...(pool.get(k) || []), r.id]);
      }
      const reusedIds = new Set<string>();
      const writes = fresh.map((w) => {
        const fields = {
          date: parseWall(w.date),
          title: w.title,
          workoutType: w.workoutType,
          activityType: w.activityType,
          detailLevel: "detailed" as const,
          targetDistanceKm: w.targetDistanceKm,
          targetPace: w.targetPace,
          targetDurationMin: w.targetDurationMin,
          description: w.description,
          steps: w.steps === undefined ? Prisma.DbNull : (w.steps as Prisma.InputJsonValue),
          status: "planned" as const,
        };
        const id = pool.get(w.date)?.shift();
        if (id) {
          reusedIds.add(id);
          return prisma.plannedWorkout.update({ where: { id }, data: fields });
        }
        return prisma.plannedWorkout.create({
          data: { planId: plan.id, phaseId: week.phaseId, weekNumber: week.weekNumber, ...fields },
        });
      });
      const leftover = reusable.filter((r) => !reusedIds.has(r.id)).map((r) => r.id);

      await prisma.$transaction([
        ...(leftover.length > 0 ? [prisma.plannedWorkout.deleteMany({ where: { id: { in: leftover } } })] : []),
        prisma.planWeek.update({
          where: { id: week.id },
          data: { detailLevel: "detailed", promotionClaimedAt: null },
        }),
        ...writes,
      ]);

      promoted++;
    } catch (err) {
      console.error(`Failed to promote week ${week.weekNumber}:`, err);
      // The week is still "outline" with its workouts intact. Instead of
      // releasing the lease (which had every later trigger pay for the same
      // failing call), push it forward so the claim above treats it as held
      // until FAILURE_BACKOFF_MS from now — then it is retried once.
      await prisma.planWeek
        .update({
          where: { id: week.id },
          data: { promotionClaimedAt: new Date(Date.now() + FAILURE_BACKOFF_MS - LEASE_STALE_MS) },
        })
        .catch(() => {});
    }
  }

  // Promote the next target week(s) to outline (maintain 2 outline weeks ahead)
  const currentOutlineCount = await prisma.planWeek.count({
    where: { planId: plan.id, detailLevel: "outline" },
  });

  const neededOutlines = Math.max(0, 2 - currentOutlineCount);
  if (neededOutlines > 0) {
    const targetWeeks = await prisma.planWeek.findMany({
      where: { planId: plan.id, detailLevel: "target" },
      orderBy: { weekNumber: "asc" },
      take: neededOutlines,
    });

    for (const tw of targetWeeks) {
      // Create outline workouts (type + approximate distance only)
      const sessionTypes = (tw.sessionTypes as string[]) || [];
      const twStart = new Date(tw.startDate);

      // One row per session code: what it is, what sport, whether it is
      // measured in km. "X" used to become "Cross_training Run 7.1 km".
      type Wt = "easy" | "long" | "tempo" | "interval" | "race_pace" | "recovery" | "rest" | "cross_training" | "strength" | "yoga" | "race" | "climbing";
      type At = "run" | "cycle" | "swim" | "hike" | "strength" | "yoga" | "rest" | "other" | "climb";
      const CODES: Record<string, { wt: Wt; at: At; title: string; km: boolean }> = {
        E: { wt: "easy", at: "run", title: "Easy Run", km: true },
        I: { wt: "interval", at: "run", title: "Intervals", km: true },
        T: { wt: "tempo", at: "run", title: "Tempo Run", km: true },
        L: { wt: "long", at: "run", title: "Long Run", km: true },
        V: { wt: "recovery", at: "run", title: "Recovery Run", km: true },
        P: { wt: "race_pace", at: "run", title: "Race-pace Run", km: true },
        R: { wt: "rest", at: "rest", title: "Rest", km: false },
        S: { wt: "strength", at: "strength", title: "S&C session", km: false },
        Y: { wt: "yoga", at: "yoga", title: "Yoga flow", km: false },
        X: { wt: "cross_training", at: "other", title: "Cross-training", km: false },
        B: { wt: "climbing", at: "climb", title: "Bouldering", km: false },
        C: { wt: "climbing", at: "climb", title: "Climbing session", km: false },
      };
      const codes = Array.from({ length: 7 }, (_, d) => sessionTypes[d] || (d === 6 ? "R" : "E"));
      // Spread the week's km over the RUN days only. Dividing by all seven
      // codes (rest days included) used to hand a 50 km week ~36 km.
      const runDays = codes.filter((c) => CODES[c]?.km).length;
      const kmPerRun = tw.targetKm && runDays > 0 ? Number(tw.targetKm) / runDays : 0;

      const outlineRows = codes.map((code, d) => {
          const c = CODES[code] || CODES.E;
          return {
            planId: plan.id,
            phaseId: tw.phaseId,
            weekNumber: tw.weekNumber,
            date: addDaysWall(twStart, d),
            title: c.title,
            workoutType: c.wt,
            activityType: c.at,
            detailLevel: "outline" as const,
            targetDistanceKm: c.km && kmPerRun > 0 ? Math.round(kmPerRun * 10) / 10 : null,
            status: "planned" as const,
          };
      });

      // Claim and fill in ONE transaction. The level used to be flipped
      // with a plain update and the rows created afterwards: two concurrent
      // triggers (second tab, cron + visit) both read the week as "target",
      // both flipped it and both inserted seven workouts — a doubled week.
      // The conditional updateMany is the claim, exactly like the promotion
      // lease above: only the request that actually changes target→outline
      // creates rows, and a crash rolls the flip back with them.
      await prisma.$transaction(async (tx) => {
        const claimed = await tx.planWeek.updateMany({
          where: { id: tw.id, detailLevel: "target" },
          data: { detailLevel: "outline" },
        });
        if (claimed.count === 0) return; // another request refilled this week
        await tx.plannedWorkout.createMany({ data: outlineRows });
      });
    }
  }

  // Update actual_km on past weeks
  const pastWeeks = await prisma.planWeek.findMany({
    where: {
      planId: plan.id,
      startDate: { lt: thisMonday },
      actualKm: null,
    },
  });

  for (const pw of pastWeeks) {
    // End of Sunday, not Sunday 00:00 — the old bound silently dropped every
    // Sunday long run from actualKm, and the value is only ever computed once.
    const weekEnd = parseWall(`${wallDateString(addDaysWall(new Date(pw.startDate), 6))}T23:59`);
    const activities = await prisma.activity.findMany({
      where: {
        userId,
        startDateLocal: { gte: new Date(pw.startDate), lte: weekEnd },
        activityType: { in: ["Run", "TrailRun", "VirtualRun", "Treadmill"] },
      },
      select: { distanceKm: true },
    });
    const actualKm = activities.reduce((sum, a) => sum + (a.distanceKm ? Number(a.distanceKm) : 0), 0);
    await prisma.planWeek.update({
      where: { id: pw.id },
      data: { actualKm: Math.round(actualKm * 10) / 10 },
    });
  }

  if (promoted > 0) {
    syncWorkoutsInBackground(userId); // freshly detailed week → watch calendar
  }

  return { promoted };
}
