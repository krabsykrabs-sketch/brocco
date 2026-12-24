import { WorkoutType, ActivityKind } from "@prisma/client";

/**
 * Validation for everything the model asks to write into a training plan.
 * Pure: it works on a snapshot of the rows involved and returns the exact
 * operations to run, so the whole batch can be judged BEFORE anything is
 * written and then applied in one transaction (apply-plan.ts). Covered by
 * scripts/dev-check-llm-layer.ts without a database.
 */

/** The Prisma enums are the single source of truth — tool schemas and validation both read these. */
export const WORKOUT_TYPES = Object.values(WorkoutType) as WorkoutType[];
export const ACTIVITY_KINDS = Object.values(ActivityKind) as ActivityKind[];

export function isWorkoutType(v: unknown): v is WorkoutType {
  return typeof v === "string" && (WORKOUT_TYPES as string[]).includes(v);
}
export function isActivityKind(v: unknown): v is ActivityKind {
  return typeof v === "string" && (ACTIVITY_KINDS as string[]).includes(v);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ids come from model output; a non-uuid handed to a uuid column makes Prisma throw rather than match nothing. */
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

/** Strict "yyyy-MM-dd" (a trailing time is ignored) → UTC-anchored wall date, or null. */
export function parseIsoDay(v: unknown): Date | null {
  if (typeof v !== "string") return null;
  const m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00.000Z`);
  // Rejects 2026-02-31, which Date would roll over into March.
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${m[1]}-${m[2]}-${m[3]}`) return null;
  return d;
}

const dayKey = (d: Date) => new Date(d).toISOString().slice(0, 10);

// Keys `update` actually writes. Anything else is rejected rather than
// dropped, so a caller never gets a success for a change that didn't happen.
// The model reliably emits field names borrowed from generate_plan's schema
// (target_distance_km) or from natural phrasing (distance_km) rather than the
// short names these tools document. Rejecting those is honest but useless —
// the user's change still doesn't happen. Accept every spelling that has one
// unambiguous meaning, and reject only genuinely unknown keys.
const UPDATE_ALIASES: Record<string, string> = {
  distance: "distance",
  distance_km: "distance",
  target_distance_km: "distance",
  km: "distance",
  pace: "pace",
  target_pace: "pace",
  duration: "duration",
  duration_min: "duration",
  target_duration_min: "duration",
  date: "date",
  new_date: "date",
  title: "title",
  description: "description",
  steps: "steps",
  workout_type: "workout_type",
  type: "workout_type",
  activity_type: "activity_type",
  sport: "activity_type",
  swap_with_workout_id: "swap_with_workout_id",
};

/**
 * Maps whatever spelling the model used onto canonical field names, keeping
 * only those the caller supports. `unknown` holds keys with no meaning here,
 * which callers reject rather than silently drop.
 */
export function normalizeUpdates(
  updates: Record<string, unknown> | undefined,
  allowed: string[]
): { values: Record<string, unknown>; unknown: string[] } {
  const values: Record<string, unknown> = {};
  const unknown: string[] = [];
  for (const [key, value] of Object.entries(updates || {})) {
    const canonical = UPDATE_ALIASES[key];
    if (!canonical || !allowed.includes(canonical)) {
      unknown.push(key);
      continue;
    }
    values[canonical] = value;
  }
  return { values, unknown };
}

/** Canonical fields `update` can write. */
export const UPDATABLE = [
  "distance",
  "pace",
  "duration",
  "workout_type",
  "activity_type",
  "title",
  "description",
  "steps",
  "date",
];

/** Keys `add` actually writes. Same contract as UPDATABLE: reject, never drop. */
export const ADDABLE = [
  "title",
  "workout_type",
  "activity_type",
  "distance",
  "pace",
  "duration",
  "description",
  "steps",
];

export type WeekLookup =
  | { kind: "resolved"; weekNumber: number }
  | { kind: "no_weeks" } // legacy plan with no PlanWeek rows — UI groups by the workout's own weekNumber
  | { kind: "outside" }; // date falls outside every week of the plan

/**
 * Plan week containing `date`, so a moved workout keeps a correct weekNumber.
 *
 * Matches the LAST overlapping week, exactly as the Plan tab does
 * (plan/page.tsx findLastIndex): a partial "Week 0" from a mid-week start spans
 * fewer than 7 days, so its naive +6 range can overlap Week 1's Monday, and the
 * last match resolves that in Week 1's favour. Resolving it the other way here
 * would file the workout under a different week than the UI displays it in.
 */
export function weekLookupIn(weeks: Array<{ weekNumber: number; startDate: Date }>, date: Date): WeekLookup {
  if (weeks.length === 0) return { kind: "no_weeks" };
  const sorted = [...weeks].sort((a, b) => a.weekNumber - b.weekNumber);
  let match: number | null = null;
  for (const w of sorted) {
    const start = new Date(w.startDate);
    const end = new Date(start.getTime() + 6 * 86400000);
    if (date >= start && date <= end) match = w.weekNumber;
  }
  return match === null ? { kind: "outside" } : { kind: "resolved", weekNumber: match };
}

/** The sport a workout type implies when the caller names none — a strength session must not default to a run. */
export function defaultActivityFor(workoutType: string): ActivityKind {
  switch (workoutType) {
    case "strength":
      return "strength";
    case "yoga":
      return "yoga";
    case "climbing":
      return "climb";
    case "rest":
      return "rest";
    case "cross_training":
      return "other";
    default:
      return "run";
  }
}

// ---------------------------------------------------------------------------
// modify_plan
// ---------------------------------------------------------------------------

export interface PlanChange {
  action: string;
  workout_id?: string;
  date?: string;
  week_number?: number;
  week_start?: string;
  target_km?: number;
  target_sessions?: number;
  updates?: Record<string, unknown>;
  reason?: string;
}

export interface SnapshotWeek {
  planId: string;
  weekNumber: number;
  startDate: Date;
}
export interface SnapshotWorkout {
  id: string;
  planId: string;
  date: Date;
  title: string;
  workoutType: string;
  status: string;
}
/** Everything validation needs to know about the database, loaded up front. */
export interface PlanSnapshot {
  activePlanId: string | null;
  /** Weeks of the active plan and of every plan a referenced workout belongs to. */
  weeks: SnapshotWeek[];
  /** Workouts referenced by id (already scoped to this user), plus the active plan's workouts on the dates being added to. */
  workouts: SnapshotWorkout[];
}

export interface WorkoutWrite {
  date?: Date;
  weekNumber?: number;
  title?: string;
  workoutType?: WorkoutType;
  activityType?: ActivityKind;
  targetDistanceKm?: number | null;
  targetPace?: string | null;
  targetDurationMin?: number | null;
  description?: string | null;
  steps?: unknown;
}

export type PlanOp =
  | { kind: "update"; workoutId: string; data: WorkoutWrite }
  | { kind: "skip"; workoutId: string }
  | { kind: "delete"; workoutId: string }
  | { kind: "add"; planId: string; data: WorkoutWrite & { date: Date; weekNumber: number; title: string; workoutType: WorkoutType; activityType: ActivityKind } }
  | { kind: "set_week_target"; planId: string; weekNumber: number; targetKm?: number; targetSessions?: number };

export interface ChangeResult {
  /** 1-based position in the batch, so an error can name "change 3". */
  index: number;
  action: string;
  workoutId?: string;
  success: boolean;
  error?: string;
  /** True when the change was valid but needed no write (an identical workout already exists). */
  skipped?: boolean;
  note?: string;
}

export interface ValidatedBatch {
  /** False when ANY change is invalid — then nothing may be written. */
  ok: boolean;
  results: ChangeResult[];
  /** Operations to run in one transaction. Only meaningful when ok. */
  ops: PlanOp[];
}

const NOT_FOUND =
  "No workout with that id on this user's plan. The workout_id is wrong or stale — re-read the plan context and use an id listed there.";

const UPDATE_SHAPE =
  'Expected shape: {"action":"update","workout_id":"<id>","updates":{"date":"2026-11-14","distance":8}} — every field to change goes INSIDE `updates` (' +
  UPDATABLE.join(", ") +
  "). A top-level `date` is only read by `add`.";

export function fieldsFromValues(
  v: Record<string, unknown>,
  verb: string
): { data: WorkoutWrite; error?: string } {
  const data: WorkoutWrite = {};
  if (v.distance !== undefined) {
    if (v.distance === null) data.targetDistanceKm = null;
    else {
      const n = Number(v.distance);
      if (!Number.isFinite(n) || n < 0 || n > 500) return { data, error: `distance must be a number of KILOMETRES between 0 and 500 — got ${JSON.stringify(v.distance)}.` };
      data.targetDistanceKm = Math.round(n * 100) / 100;
    }
  }
  if (v.duration !== undefined) {
    if (v.duration === null) data.targetDurationMin = null;
    else {
      const n = Number(v.duration);
      if (!Number.isFinite(n) || n < 0 || n > 1440) return { data, error: `duration must be a number of MINUTES between 0 and 1440 — got ${JSON.stringify(v.duration)}.` };
      data.targetDurationMin = Math.round(n);
    }
  }
  if (v.pace !== undefined) data.targetPace = v.pace === null || v.pace === "" ? null : String(v.pace).slice(0, 60);
  if (v.workout_type !== undefined) {
    const wt = String(v.workout_type).trim().toLowerCase();
    if (!isWorkoutType(wt)) return { data, error: `workout_type "${String(v.workout_type)}" is not valid. Use one of: ${WORKOUT_TYPES.join(", ")}.` };
    data.workoutType = wt;
  }
  if (v.activity_type !== undefined) {
    const at = String(v.activity_type).trim().toLowerCase();
    if (!isActivityKind(at)) return { data, error: `activity_type "${String(v.activity_type)}" is not valid. Use one of: ${ACTIVITY_KINDS.join(", ")}.` };
    data.activityType = at;
  }
  if (v.title !== undefined) {
    const title = String(v.title ?? "").trim();
    if (!title) return { data, error: `${verb} was given an empty title.` };
    data.title = title.slice(0, 120);
  }
  if (v.description !== undefined) data.description = v.description === null ? null : String(v.description);
  if (v.steps !== undefined) {
    if (v.steps !== null && !Array.isArray(v.steps)) return { data, error: "steps must be an array of step objects." };
    data.steps = v.steps;
  }
  return { data };
}

/**
 * Judges a whole modify_plan batch against a snapshot. Nothing here writes.
 * Any invalid change makes the batch not-ok; the per-change results say which
 * one and why, so the model can fix just that and resend.
 */
export function validatePlanChanges(changes: PlanChange[], snap: PlanSnapshot): ValidatedBatch {
  const results: ChangeResult[] = [];
  const ops: PlanOp[] = [];
  const byId = new Map(snap.workouts.map((w) => [w.id, w]));
  const weeksOf = (planId: string) => snap.weeks.filter((w) => w.planId === planId);
  const deleted = new Set<string>();

  changes.forEach((c, i) => {
    const index = i + 1;
    const action = String(c?.action ?? "");
    const fail = (error: string, workoutId?: string) => results.push({ index, action, workoutId, success: false, error });

    if (action === "update" || action === "skip" || action === "delete") {
      if (!c.workout_id) return fail(`${action} needs a \`workout_id\`.`);
      const workout = isUuid(c.workout_id) ? byId.get(c.workout_id) : undefined;
      // workout_id values come from LLM tool output — never trust them alone.
      // The snapshot is loaded through the plan's userId, so an id that is
      // missing here doesn't exist OR belongs to someone else.
      if (!workout) return fail(NOT_FOUND, c.workout_id);
      if (deleted.has(workout.id)) return fail("This workout is deleted by an earlier change in the same batch.", workout.id);

      if (action === "skip") {
        ops.push({ kind: "skip", workoutId: workout.id });
        results.push({ index, action, workoutId: workout.id, success: true });
        return;
      }
      if (action === "delete") {
        deleted.add(workout.id);
        ops.push({ kind: "delete", workoutId: workout.id });
        results.push({ index, action, workoutId: workout.id, success: true });
        return;
      }

      // update — an unrecognised key means the caller asked for something
      // this action cannot do. Silently dropping it applies part of the
      // requested change and reports it as fully done — reject instead.
      const norm = normalizeUpdates(c.updates && typeof c.updates === "object" ? c.updates : undefined, UPDATABLE);
      if (norm.unknown.length > 0) {
        return fail(
          `update does not support ${norm.unknown.map((k) => `\`${k}\``).join(", ")}. Supported: ${UPDATABLE.join(", ")}.`,
          workout.id
        );
      }
      // No effective field: `updates` missing or empty (typically with the
      // new date at the top level). This used to stamp the row "modified"
      // and report success while nothing the athlete asked for had changed.
      if (Object.keys(norm.values).length === 0) {
        return fail(`update has no field to change${c.date ? " (a top-level `date` is ignored by update)" : ""}. ${UPDATE_SHAPE}`, workout.id);
      }
      const { data, error } = fieldsFromValues(norm.values, "update");
      if (error) return fail(error, workout.id);

      // modify_plan's whole purpose includes "moving workouts across weeks",
      // so `date` has to actually move the row — and carry week_number with
      // it, or the workout lands in the right day but the wrong plan week.
      if (norm.values.date !== undefined) {
        const newDate = parseIsoDay(norm.values.date);
        if (!newDate) return fail(`"${String(norm.values.date)}" is not a valid ISO date (YYYY-MM-DD).`, workout.id);
        // Scoped to the workout's OWN plan, not the active one — modifying a
        // workout on an archived plan must not stamp it with the active
        // plan's week numbers.
        const week = weekLookupIn(weeksOf(workout.planId), newDate);
        // Moving a workout outside every week of the plan would leave it
        // filed under a week it no longer falls in — the Plan tab groups
        // strictly by weekNumber, so it would vanish from the view.
        if (week.kind === "outside") {
          return fail(`${dayKey(newDate)} falls outside every week of this plan, so the workout would not show up anywhere.`, workout.id);
        }
        data.date = newDate;
        if (week.kind === "resolved") data.weekNumber = week.weekNumber;
      }
      ops.push({ kind: "update", workoutId: workout.id, data });
      results.push({ index, action, workoutId: workout.id, success: true });
      return;
    }

    if (action === "add") {
      if (!c.date) return fail("add needs a `date`.");
      if (!snap.activePlanId) return fail("No active plan to add a workout to.");
      if (!c.updates || typeof c.updates !== "object") {
        return fail("add needs an `updates` object describing the workout (title, workout_type, activity_type, distance or duration, ...).");
      }
      const norm = normalizeUpdates(c.updates, ADDABLE);
      if (norm.unknown.length > 0) {
        return fail(`add does not support ${norm.unknown.map((k) => `\`${k}\``).join(", ")}. Supported: ${ADDABLE.join(", ")}.`);
      }
      const addDate = parseIsoDay(c.date);
      if (!addDate) return fail(`"${String(c.date)}" is not a valid ISO date (YYYY-MM-DD).`);
      const { data, error } = fieldsFromValues(norm.values, "add");
      if (error) return fail(error);

      // weekNumber was hard-coded to 0. The Plan tab groups strictly by
      // weekNumber against the plan's PlanWeek rows, so a week-0 workout on
      // a plan with no Week 0 rendered nowhere — created successfully,
      // reported as done, and invisible to the user.
      const week = weekLookupIn(weeksOf(snap.activePlanId), addDate);
      if (week.kind === "outside") {
        return fail(`${dayKey(addDate)} falls outside every week of this plan, so the workout would not show up anywhere.`);
      }

      const workoutType: WorkoutType = data.workoutType ?? "easy";
      const title = data.title ?? "New workout";
      // Dropping activity_type silently turned a requested bike session into a run.
      const activityType: ActivityKind = data.activityType ?? defaultActivityFor(workoutType);

      // A retried batch (the first attempt landed but its reply was lost)
      // must not create the session twice. Same day, type and title already
      // on the plan = already added.
      const twin = snap.workouts.find(
        (w) =>
          w.planId === snap.activePlanId &&
          w.status !== "skipped" &&
          !deleted.has(w.id) &&
          dayKey(w.date) === dayKey(addDate) &&
          w.workoutType === workoutType &&
          w.title.trim().toLowerCase() === title.trim().toLowerCase()
      );
      if (twin) {
        results.push({
          index,
          action,
          workoutId: twin.id,
          success: true,
          skipped: true,
          note: `An identical workout ("${twin.title}", ${workoutType}, ${dayKey(addDate)}) is already on the plan (id ${twin.id}) — not added again.`,
        });
        return;
      }

      ops.push({
        kind: "add",
        planId: snap.activePlanId,
        data: { ...data, date: addDate, weekNumber: week.kind === "resolved" ? week.weekNumber : 0, title, workoutType, activityType },
      });
      results.push({ index, action, success: true });
      return;
    }

    if (action === "set_week_target") {
      if (!snap.activePlanId) return fail("No active plan.");
      const weeks = weeksOf(snap.activePlanId);
      if (weeks.length === 0) return fail("This plan has no week records to set a target on.");

      // The week must be named unambiguously: by number, by a date inside
      // it, or both — and when both are given they have to agree.
      let byNumber: number | null = null;
      if (c.week_number !== undefined && c.week_number !== null) {
        const n = Number(c.week_number);
        if (!Number.isInteger(n) || !weeks.some((w) => w.weekNumber === n)) {
          return fail(`week_number ${JSON.stringify(c.week_number)} is not a week of the active plan (weeks ${Math.min(...weeks.map((w) => w.weekNumber))}–${Math.max(...weeks.map((w) => w.weekNumber))}).`);
        }
        byNumber = n;
      }
      let byDate: number | null = null;
      if (c.week_start !== undefined && c.week_start !== null) {
        const d = parseIsoDay(c.week_start);
        if (!d) return fail(`week_start "${String(c.week_start)}" is not a valid ISO date (YYYY-MM-DD).`);
        const lookup = weekLookupIn(weeks, d);
        if (lookup.kind !== "resolved") return fail(`week_start ${dayKey(d)} does not fall in any week of the active plan.`);
        byDate = lookup.weekNumber;
      }
      if (byNumber === null && byDate === null) return fail("set_week_target needs `week_number` (as shown in the plan context / plan_outline) or `week_start` (a date inside that week).");
      if (byNumber !== null && byDate !== null && byNumber !== byDate) {
        return fail(`week_number ${byNumber} and week_start ${String(c.week_start)} name different weeks (that date is in week ${byDate}). Send the one you mean.`);
      }
      const weekNumber = (byNumber ?? byDate) as number;

      const op: PlanOp = { kind: "set_week_target", planId: snap.activePlanId, weekNumber };
      if (c.target_km !== undefined && c.target_km !== null) {
        const km = Number(c.target_km);
        if (!Number.isFinite(km) || km < 0 || km > 400) return fail(`target_km must be between 0 and 400 — got ${JSON.stringify(c.target_km)}.`);
        op.targetKm = Math.round(km * 10) / 10;
      }
      if (c.target_sessions !== undefined && c.target_sessions !== null) {
        const s = Number(c.target_sessions);
        if (!Number.isInteger(s) || s < 0 || s > 21) return fail(`target_sessions must be a whole number between 0 and 21 — got ${JSON.stringify(c.target_sessions)}.`);
        op.targetSessions = s;
      }
      if (op.targetKm === undefined && op.targetSessions === undefined) {
        return fail("set_week_target needs `target_km` and/or `target_sessions`.");
      }
      ops.push(op);
      results.push({ index, action, success: true, note: `week ${weekNumber}` });
      return;
    }

    // Unknown action. Previously these fell through and recorded nothing at
    // all, so the caller saw an empty result set and reported success.
    fail(`Unknown action "${action}". Use update, skip, add, delete or set_week_target.`, c?.workout_id);
  });

  return { ok: results.every((r) => r.success), results, ops };
}

/** "change 2 (update on <id>): <error>" for every failed change. */
export function describeFailures(results: ChangeResult[]): string {
  return results
    .filter((r) => !r.success)
    .map((r) => `change ${r.index} (${r.action}${r.workoutId ? ` on ${r.workoutId}` : ""}): ${r.error}`)
    .join(" | ");
}

// ---------------------------------------------------------------------------
// adjust_plan window
// ---------------------------------------------------------------------------

/** adjust_plan covers the two-week detail window: up to this many days ahead of today. */
export const ADJUST_WINDOW_DAYS = 14;

/** Null when `dateStr` (yyyy-MM-dd) is inside the adjust window; otherwise the error to return. */
export function adjustWindowError(dateStr: string, todayStr: string, what: string): string | null {
  const d = parseIsoDay(dateStr);
  const today = parseIsoDay(todayStr);
  if (!d || !today) return null;
  const daysAhead = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (daysAhead <= ADJUST_WINDOW_DAYS) return null;
  return `${what} ${dateStr} is ${daysAhead} days out — adjust_plan only covers the next ${ADJUST_WINDOW_DAYS} days. Nothing was changed. Use modify_plan for changes further ahead.`;
}

// ---------------------------------------------------------------------------
// Week promotion (outline → detailed)
// ---------------------------------------------------------------------------

export interface GeneratedWorkout {
  date: string;
  title: string;
  workout_type: string;
  activity_type?: string;
  target_distance_km?: number;
  target_pace?: string;
  target_duration_min?: number;
  description?: string;
  steps?: unknown;
}

export interface CleanWorkout {
  date: string; // yyyy-MM-dd
  title: string;
  workoutType: WorkoutType;
  activityType: ActivityKind;
  targetDistanceKm: number | null;
  targetPace: string | null;
  targetDurationMin: number | null;
  description: string | null;
  steps: unknown;
}

const WORKOUT_TYPE_REPAIRS: Record<string, WorkoutType> = {
  intervals: "interval",
  long_run: "long",
  easy_run: "easy",
  recovery_run: "recovery",
  tempo_run: "tempo",
  threshold: "tempo",
  racepace: "race_pace",
  crosstraining: "cross_training",
  cross: "cross_training",
  mobility: "yoga",
  climb: "climbing",
  bouldering: "climbing",
  rest_day: "rest",
  "s&c": "strength",
};

/** Last day (yyyy-MM-dd) of the plan week starting on `weekStart`: its Sunday. A mid-week "week 0" is short. */
export function weekEndFor(weekStart: string): string {
  const start = parseIsoDay(weekStart);
  if (!start) return weekStart;
  const dow = start.getUTCDay() === 0 ? 7 : start.getUTCDay();
  return dayKey(new Date(start.getTime() + (7 - dow) * 86400000));
}

/**
 * Cleans one generated week before it is written: rows dated outside the
 * week (or with no usable date or title) are dropped, off-enum types are
 * repaired from the obvious synonyms or from the other type field, numbers
 * are coerced to what the columns accept. Never throws — a single bad row
 * used to fail the Prisma write and with it the whole week's promotion.
 */
export function sanitizeGeneratedWeek(
  raw: unknown,
  weekStart: string
): { workouts: CleanWorkout[]; dropped: string[]; repaired: string[] } {
  const workouts: CleanWorkout[] = [];
  const dropped: string[] = [];
  const repaired: string[] = [];
  const weekEnd = weekEndFor(weekStart);
  const rows = Array.isArray(raw) ? raw : [];

  rows.forEach((row, i) => {
    if (!row || typeof row !== "object") return void dropped.push(`#${i + 1}: not an object`);
    const w = row as Partial<GeneratedWorkout>;
    const d = parseIsoDay(w.date);
    if (!d) return void dropped.push(`#${i + 1}: invalid date ${JSON.stringify(w.date)}`);
    const date = dayKey(d);
    if (date < weekStart || date > weekEnd) return void dropped.push(`#${i + 1}: ${date} is outside ${weekStart}..${weekEnd}`);
    const title = typeof w.title === "string" ? w.title.trim() : "";
    if (!title) return void dropped.push(`#${i + 1}: no title`);

    const rawWt = String(w.workout_type ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const rawAt = String(w.activity_type ?? "").trim().toLowerCase();
    let workoutType: WorkoutType | null = isWorkoutType(rawWt) ? rawWt : WORKOUT_TYPE_REPAIRS[rawWt] ?? null;
    let activityType: ActivityKind | null = isActivityKind(rawAt) ? rawAt : null;
    if (!workoutType) {
      // Infer from the sport rather than defaulting to "easy" — that would
      // relabel a strength session as an easy run.
      workoutType =
        activityType === "strength" ? "strength"
        : activityType === "yoga" ? "yoga"
        : activityType === "climb" ? "climbing"
        : activityType === "rest" ? "rest"
        : activityType && activityType !== "run" ? "cross_training"
        : "easy";
      repaired.push(`#${i + 1}: workout_type ${JSON.stringify(w.workout_type)} → ${workoutType}`);
    } else if (workoutType !== rawWt) {
      repaired.push(`#${i + 1}: workout_type ${JSON.stringify(w.workout_type)} → ${workoutType}`);
    }
    if (!activityType) {
      activityType = defaultActivityFor(workoutType);
      if (rawAt) repaired.push(`#${i + 1}: activity_type ${JSON.stringify(w.activity_type)} → ${activityType}`);
    }

    const km = Number(w.target_distance_km);
    const min = Number(w.target_duration_min);
    workouts.push({
      date,
      title: title.slice(0, 120),
      workoutType,
      activityType,
      targetDistanceKm: w.target_distance_km != null && Number.isFinite(km) && km > 0 && km <= 500 ? Math.round(km * 100) / 100 : null,
      targetPace: typeof w.target_pace === "string" && w.target_pace.trim() ? w.target_pace.trim().slice(0, 60) : null,
      // The column is an integer; "22.5" used to fail the whole write.
      targetDurationMin: w.target_duration_min != null && Number.isFinite(min) && min > 0 && min <= 1440 ? Math.round(min) : null,
      description: typeof w.description === "string" && w.description.trim() ? w.description : null,
      steps: Array.isArray(w.steps) ? w.steps : undefined,
    });
  });

  return { workouts, dropped, repaired };
}
