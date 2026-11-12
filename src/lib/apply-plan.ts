import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import type { WorkoutType, ActivityKind, WeekDetailLevel, WorkoutDetailLevel } from "@prisma/client";
import {
  validatePlanChanges,
  weekLookupIn,
  isUuid,
  parseIsoDay,
  type PlanChange,
  type PlanSnapshot,
  type ChangeResult,
  type WeekLookup,
} from "@/lib/plan-changes";

// The validation rules (aliases, enums, week lookup) are pure and live in
// plan-changes.ts; re-exported here for the callers that always imported them
// from this module.
export { normalizeUpdates } from "@/lib/plan-changes";

export async function applyPlanGeneration(
  userId: string,
  payload: Record<string, unknown>
) {
  const planName = payload.plan_name as string;
  const goal = payload.goal as string;
  const raceDate = payload.race_date as string;
  const startDate = payload.start_date as string;
  const phases = payload.phases as Array<{
    name: string;
    description?: string;
    start_week: number;
    end_week: number;
  }>;
  const planWeeks = (payload.plan_weeks || []) as Array<{
    week_number: number;
    start_date: string;
    detail_level: string;
    target_km: number;
    target_sessions: number;
    session_types?: string[];
  }>;
  const workouts = (payload.workouts || []) as Array<{
    date: string;
    week_number: number;
    title: string;
    workout_type: string;
    detail_level?: string;
    activity_type?: string;
    target_distance_km?: number;
    target_pace?: string;
    target_duration_min?: number;
    description?: string;
    steps?: unknown;
  }>;

  const lastWeek = planWeeks.length > 0
    ? planWeeks.reduce((latest, w) => w.start_date > latest ? w.start_date : latest, planWeeks[0].start_date)
    : raceDate || startDate;
  const endDateObj = new Date(lastWeek);
  endDateObj.setDate(endDateObj.getDate() + 6);

  // One transaction: if any step fails, the old plan stays active and no
  // partial new plan exists — re-approving after a failure is then safe.
  const plan = await prisma.$transaction(async (tx) => {
    // Deactivate any existing active plan (inside the tx so a failure
    // later in generation leaves the old plan untouched and active)
    await tx.plan.updateMany({
      where: { userId, status: "active" },
      data: { status: "completed" },
    });

    const created = await tx.plan.create({
      data: {
        userId,
        name: planName,
        goal,
        raceDate: raceDate ? new Date(raceDate) : endDateObj,
        startDate: new Date(startDate),
        endDate: endDateObj,
        status: "active",
      },
    });

    const phaseMap: Record<string, string> = {};
    for (let i = 0; i < phases.length; i++) {
      const p = phases[i];
      const phase = await tx.planPhase.create({
        data: {
          planId: created.id,
          name: p.name,
          orderIndex: i,
          description: p.description || null,
          startWeek: p.start_week,
          endWeek: p.end_week,
        },
      });
      for (let w = p.start_week; w <= p.end_week; w++) {
        phaseMap[String(w)] = phase.id;
      }
    }

    if (planWeeks.length > 0) {
      const validDetailLevels: WeekDetailLevel[] = ["detailed", "outline", "target"];
      await tx.planWeek.createMany({
        data: planWeeks.map((pw) => ({
          planId: created.id,
          phaseId: phaseMap[String(pw.week_number)] || null,
          weekNumber: pw.week_number,
          startDate: new Date(pw.start_date),
          detailLevel: (validDetailLevels.includes(pw.detail_level as WeekDetailLevel) ? pw.detail_level : "target") as WeekDetailLevel,
          targetKm: pw.target_km ?? null,
          targetSessions: pw.target_sessions ?? null,
          sessionTypes: pw.session_types || undefined,
        })),
      });
    }

    const validWorkoutDetail: WorkoutDetailLevel[] = ["detailed", "outline"];
    await tx.plannedWorkout.createMany({
      data: workouts.map((w) => ({
        planId: created.id,
        phaseId: phaseMap[String(w.week_number)] || null,
        weekNumber: w.week_number,
        date: new Date(w.date),
        title: w.title,
        workoutType: (w.workout_type || "easy") as WorkoutType,
        activityType: (w.activity_type || "run") as ActivityKind,
        detailLevel: (validWorkoutDetail.includes(w.detail_level as WorkoutDetailLevel) ? w.detail_level : "detailed") as WorkoutDetailLevel,
        targetDistanceKm: w.target_distance_km ?? null,
        targetPace: w.target_pace || null,
        targetDurationMin: w.target_duration_min ?? null,
        description: w.description || null,
        steps: w.steps ?? undefined,
        status: "planned" as const,
      })),
    });

    if (raceDate) {
      await tx.userProfile.update({
        where: { userId },
        data: {
          goalRace: planName,
          goalRaceDate: new Date(raceDate),
          goalTime: goal,
        },
      });
    }

    return created;
  });

  return { planId: plan.id, planName: plan.name };
}

/**
 * Plan week containing `date`, so a moved workout keeps a correct weekNumber.
 * Scoped to the workout's OWN plan, not the active one — modifying a workout on
 * an archived plan must not stamp it with the active plan's week numbers.
 * The matching rule itself (last overlapping week) is weekLookupIn.
 */
export async function weekNumberForDate(planId: string, date: Date): Promise<WeekLookup> {
  const weeks = await prisma.planWeek.findMany({
    where: { planId },
    orderBy: { weekNumber: "asc" },
    select: { weekNumber: true, startDate: true },
  });
  return weekLookupIn(weeks, date);
}

export interface PlanModificationOutcome {
  /** True when the batch was valid and its writes were committed (possibly zero writes, if every change was already in place). */
  applied: boolean;
  /** Number of rows actually written. */
  written: number;
  results: ChangeResult[];
}

/** Loads exactly the rows validatePlanChanges needs, all scoped through the plan's userId. */
async function loadPlanSnapshot(userId: string, changes: PlanChange[]): Promise<PlanSnapshot> {
  const ids = [...new Set(changes.map((c) => c?.workout_id).filter(isUuid))];
  const addDates = changes
    .filter((c) => c?.action === "add")
    .map((c) => parseIsoDay(c.date))
    .filter((d): d is Date => d !== null);

  const select = { id: true, planId: true, date: true, title: true, workoutType: true, status: true } as const;
  const [activePlan, referenced] = await Promise.all([
    prisma.plan.findFirst({ where: { userId, status: "active" }, select: { id: true } }),
    ids.length > 0
      ? prisma.plannedWorkout.findMany({ where: { id: { in: ids }, plan: { userId } }, select })
      : Promise.resolve([]),
  ]);
  const onAddDates =
    activePlan && addDates.length > 0
      ? await prisma.plannedWorkout.findMany({ where: { planId: activePlan.id, date: { in: addDates } }, select })
      : [];
  const planIds = [...new Set([...(activePlan ? [activePlan.id] : []), ...referenced.map((w) => w.planId)])];
  const weeks =
    planIds.length > 0
      ? await prisma.planWeek.findMany({
          where: { planId: { in: planIds } },
          orderBy: { weekNumber: "asc" },
          select: { planId: true, weekNumber: true, startDate: true },
        })
      : [];

  const workouts = new Map([...referenced, ...onAddDates].map((w) => [w.id, w]));
  return { activePlanId: activePlan?.id ?? null, weeks, workouts: [...workouts.values()] };
}

/**
 * Applies a modify_plan batch: all of it or none of it.
 *
 * The whole batch is validated against a snapshot first (enums, dates, that
 * every id is on this user's plan, that an update actually changes
 * something). Only a fully valid batch is written, inside one transaction.
 * Changes used to be applied one by one as they were read, so a bad enum in
 * change 4 threw out of Prisma after changes 1–3 had landed — and the coach,
 * told "the tool crashed", retried the whole batch on top of them.
 */
export async function applyPlanModifications(userId: string, changes: PlanChange[]): Promise<PlanModificationOutcome> {
  const snapshot = await loadPlanSnapshot(userId, changes);
  const batch = validatePlanChanges(changes, snapshot);
  if (!batch.ok) return { applied: false, written: 0, results: batch.results };
  if (batch.ops.length === 0) return { applied: true, written: 0, results: batch.results };

  try {
    await prisma.$transaction(async (tx) => {
      for (const op of batch.ops) {
        if (op.kind === "update") {
          const { steps, ...rest } = op.data;
          await tx.plannedWorkout.update({
            where: { id: op.workoutId },
            data: {
              ...rest,
              ...(steps !== undefined ? { steps: steps === null ? Prisma.DbNull : (steps as Prisma.InputJsonValue) } : {}),
              status: "modified",
            },
          });
        } else if (op.kind === "skip") {
          await tx.plannedWorkout.update({ where: { id: op.workoutId }, data: { status: "skipped" } });
        } else if (op.kind === "delete") {
          await tx.plannedWorkout.delete({ where: { id: op.workoutId } });
        } else if (op.kind === "add") {
          const { steps, ...rest } = op.data;
          await tx.plannedWorkout.create({
            data: {
              planId: op.planId,
              ...rest,
              ...(steps != null ? { steps: steps as Prisma.InputJsonValue } : {}),
            },
          });
        } else if (op.kind === "set_week_target") {
          await tx.planWeek.update({
            where: { planId_weekNumber: { planId: op.planId, weekNumber: op.weekNumber } },
            data: {
              ...(op.targetKm !== undefined ? { targetKm: op.targetKm } : {}),
              ...(op.targetSessions !== undefined ? { targetSessions: op.targetSessions } : {}),
            },
          });
        }
      }
    });
  } catch (err) {
    // A row changed or vanished between the snapshot and the write (a second
    // device, the weekly promotion). The transaction rolled back, so the
    // honest report is "nothing was changed", per change.
    console.error("[modify_plan] transaction failed, rolled back:", err);
    return {
      applied: false,
      written: 0,
      results: batch.results.map((r) => ({
        ...r,
        success: false,
        skipped: undefined,
        error: "The plan changed while this batch was being applied, so it was rolled back. Re-read the plan (query_data workout_details) and send the batch again.",
      })),
    };
  }

  return { applied: true, written: batch.ops.length, results: batch.results };
}
