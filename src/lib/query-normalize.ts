import {
  RUN_TYPES,
  CYCLE_TYPES,
  SWIM_TYPES,
  HIKE_TYPES,
  STRENGTH_TYPES,
  CLIMB_TYPES,
  YOGA_TYPES,
} from "@/lib/activity-types";

/**
 * Normalisation of the filters the model passes to query_data. Pure, tested
 * in scripts/dev-check-llm-layer.ts.
 *
 * Activity rows store Strava-style sport types ("Run", "TrailRun", "Ride"),
 * dates are wall-clock timestamps anchored to UTC. The model asks for "run"
 * and for "up to 2026-11-10" — which, taken literally, matched no row and
 * stopped at the first millisecond of the 10th.
 */

export type SportFamily = "run" | "cycle" | "swim" | "hike" | "strength" | "climb" | "yoga" | "other";

// Same lists the plan matcher uses (activity-types.ts). "Workout" sits in
// the strength list there, so it is strength here too.
const FAMILY_TYPES: Record<Exclude<SportFamily, "other">, string[]> = {
  run: RUN_TYPES,
  cycle: CYCLE_TYPES,
  swim: SWIM_TYPES,
  hike: HIKE_TYPES,
  strength: STRENGTH_TYPES,
  climb: CLIMB_TYPES,
  yoga: YOGA_TYPES,
};

const FAMILY_ALIASES: Record<string, Exclude<SportFamily, "other">> = {
  run: "run", runs: "run", running: "run", jog: "run", jogging: "run",
  cycle: "cycle", cycling: "cycle", bike: "cycle", biking: "cycle", ride: "cycle", rides: "cycle",
  swim: "swim", swims: "swim", swimming: "swim",
  hike: "hike", hikes: "hike", hiking: "hike", walk: "hike", walks: "hike", walking: "hike",
  strength: "strength", gym: "strength", weights: "strength", "s&c": "strength",
  climb: "climb", climbing: "climb", bouldering: "climb",
  yoga: "yoga", mobility: "yoga",
};

const KNOWN_TYPES = Object.values(FAMILY_TYPES).flat();

/** The sport family of a stored activity type ("TrailRun" → "run"). */
export function familyOf(activityType: string): SportFamily {
  for (const [family, types] of Object.entries(FAMILY_TYPES) as Array<[Exclude<SportFamily, "other">, string[]]>) {
    if (types.includes(activityType)) return family;
  }
  return "other";
}

/**
 * What an `activity_type` filter means as a Prisma `activityType` condition:
 * a family name expands to every stored type of that family; an exact type
 * in any casing matches that type; anything else is matched as written,
 * case-insensitively. Null = no filter.
 */
export function activityTypeCondition(
  raw: unknown
): { in: string[] } | { equals: string; mode: "insensitive" } | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const key = raw.trim().toLowerCase();
  const exact = KNOWN_TYPES.find((t) => t.toLowerCase() === key);
  // "Run" asks for runs, not for the literal type only — a trail run is a run.
  const family = FAMILY_ALIASES[key];
  if (family) return { in: [...FAMILY_TYPES[family]] };
  if (exact) return { in: [exact] };
  return { equals: raw.trim(), mode: "insensitive" };
}

const DAY = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/;

/** Start bound: the given day at 00:00 wall time (or the given minute). Null if unparseable. */
export function parseRangeStart(raw: unknown): Date | null {
  if (typeof raw !== "string") return null;
  const m = raw.trim().match(DAY);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2] || "00:00"}:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * End bound, INCLUSIVE: a date-only value means the whole of that day
 * (23:59:59.999), so "date_to: 2026-11-10" includes the evening run on the
 * 10th. A value with a time is taken as that minute.
 */
export function parseRangeEndInclusive(raw: unknown): Date | null {
  if (typeof raw !== "string") return null;
  const m = raw.trim().match(DAY);
  if (!m) return null;
  const d = m[2] ? new Date(`${m[1]}T${m[2]}:59.999Z`) : new Date(`${m[1]}T23:59:59.999Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const QUERY_LIMIT_MAX = 100;

/** `limit` clamped to 1..100; anything unusable falls back to the default. */
export function clampLimit(raw: unknown, fallback = 20): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(QUERY_LIMIT_MAX, Math.floor(n));
}

/** Monday ("yyyy-MM-dd") of the wall week containing a wall-anchored timestamp. */
export function wallWeekKey(d: Date): string {
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
  return new Date(day.getTime() - (dow - 1) * 86400000).toISOString().slice(0, 10);
}

export interface WeekSummaryRow {
  week: string;
  sessions: number;
  hours: number;
  /** Running kilometres only — never a total across sports. */
  run_km: number;
  by_sport: Partial<Record<SportFamily, { sessions: number; km: number; hours: number }>>;
}

/**
 * Weekly totals broken down per sport family. One summed "km" used to add
 * bike and run kilometres together, which the coach then reported as
 * weekly mileage.
 */
export function summarizeWeeks(
  activities: Array<{ activityType: string; distanceKm: unknown; durationMin: unknown; startDateLocal: Date }>
): WeekSummaryRow[] {
  const weeks = new Map<string, WeekSummaryRow & { minutes: number; sportMinutes: Partial<Record<SportFamily, number>> }>();
  for (const a of activities) {
    const key = wallWeekKey(new Date(a.startDateLocal));
    let row = weeks.get(key);
    if (!row) {
      row = { week: key, sessions: 0, hours: 0, run_km: 0, by_sport: {}, minutes: 0, sportMinutes: {} };
      weeks.set(key, row);
    }
    const family = familyOf(a.activityType);
    const km = a.distanceKm == null ? 0 : Number(a.distanceKm) || 0;
    const min = a.durationMin == null ? 0 : Number(a.durationMin) || 0;
    const sport = row.by_sport[family] ?? { sessions: 0, km: 0, hours: 0 };
    sport.sessions++;
    sport.km += km;
    row.by_sport[family] = sport;
    row.sportMinutes[family] = (row.sportMinutes[family] ?? 0) + min;
    row.sessions++;
    row.minutes += min;
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return [...weeks.values()]
    .sort((a, b) => a.week.localeCompare(b.week))
    .map(({ minutes, sportMinutes, ...row }) => {
      const by_sport: WeekSummaryRow["by_sport"] = {};
      for (const [family, s] of Object.entries(row.by_sport) as Array<[SportFamily, { sessions: number; km: number; hours: number }]>) {
        by_sport[family] = { sessions: s.sessions, km: r1(s.km), hours: r1((sportMinutes[family] ?? 0) / 60) };
      }
      return { week: row.week, sessions: row.sessions, hours: r1(minutes / 60), run_km: by_sport.run?.km ?? 0, by_sport };
    });
}
