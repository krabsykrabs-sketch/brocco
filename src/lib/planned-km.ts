/**
 * ONE definition of "planned running km for the week".
 *
 * There used to be two, and they disagreed: the chat context called
 * PlanWeek.targetKm authoritative and forbade summing the sessions, while the
 * opener and the weekly review summed every planned session's distance (bike
 * rides included) and never looked at the target. The same week was "18 km
 * planned" in chat and "26 km planned" in the opener.
 *
 * The rule, used by the chat context, the opener, the briefing and the weekly
 * review:
 *   1. the week's target_km when the plan sets one (> 0) — it is what the
 *      coach decided the week should hold, and it survives runs that carry
 *      no distance;
 *   2. otherwise the sum of the planned RUN distances (rest days, skipped
 *      sessions and other sports excluded);
 *   3. when both exist and differ by more than 10%, both are reported, so
 *      neither silently wins — the coach can then fix the target
 *      (modify_plan set_week_target) or the sessions.
 *
 * The pure part lives here so it is testable without a database
 * (scripts/dev-check-llm-layer.ts); plannedKmForWeek below adds the lookup.
 */

export interface PlannedKmInput {
  workoutType: string;
  activityType: string;
  status?: string | null;
  targetDistanceKm: unknown;
}

export interface PlannedKm {
  /** The figure to show as "planned km" for the week. */
  km: number;
  source: "target" | "sessions" | "none";
  /** PlanWeek.targetKm when set (> 0), else null. */
  targetKm: number | null;
  /** Sum of planned run distances for the week. */
  sessionsKm: number;
  /** True when both figures exist and differ by more than 10% of the target. */
  disagree: boolean;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function sumPlannedRunKm(workouts: PlannedKmInput[]): number {
  return round1(
    workouts
      .filter((w) => w.activityType === "run" && w.workoutType !== "rest" && w.status !== "skipped")
      .reduce((sum, w) => {
        const km = w.targetDistanceKm == null ? 0 : Number(w.targetDistanceKm);
        return sum + (Number.isFinite(km) && km > 0 ? km : 0);
      }, 0)
  );
}

export function resolvePlannedKm(targetKmRaw: unknown, workouts: PlannedKmInput[]): PlannedKm {
  const t = targetKmRaw == null ? NaN : Number(targetKmRaw);
  const targetKm = Number.isFinite(t) && t > 0 ? round1(t) : null;
  const sessionsKm = sumPlannedRunKm(workouts);
  if (targetKm != null) {
    const disagree = sessionsKm > 0 && Math.abs(sessionsKm - targetKm) > targetKm * 0.1;
    return { km: targetKm, source: "target", targetKm, sessionsKm, disagree };
  }
  if (sessionsKm > 0) return { km: sessionsKm, source: "sessions", targetKm: null, sessionsKm, disagree: false };
  return { km: 0, source: "none", targetKm: null, sessionsKm: 0, disagree: false };
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * "22km planned" — plus, when the two figures disagree, the other one, so a
 * prose generator quoting either number is quoting something that was given.
 */
export function describePlannedKm(p: PlannedKm): string {
  if (p.source === "none") return "no running km planned";
  if (p.source === "sessions") return `${fmt(p.km)}km planned (sum of the planned runs; the week has no km target)`;
  return p.disagree
    ? `${fmt(p.km)}km planned (the week's target; the planned runs listed add up to ${fmt(p.sessionsKm)}km)`
    : `${fmt(p.km)}km planned`;
}
