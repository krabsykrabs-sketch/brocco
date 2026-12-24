/**
 * What a Strava re-import may overwrite on an activity that already exists.
 * Pure — no database — so the decisions are fixture-tested
 * (scripts/dev-check-strava-merge.ts).
 *
 * Two things used to go wrong in the upsert's update path:
 *
 *  1. It rewrote every column on every pass, so a distance, name or RPE the
 *     athlete had corrected in Brocco was silently reverted by the next
 *     webhook update, auto-sync or backfill.
 *  2. The list endpoint (auto-sync, backfill) returns SUMMARY activities,
 *     which carry no calories, no perceived exertion and no splits. Written
 *     over a row the webhook had stored from the DETAIL endpoint, they nulled
 *     those columns and replaced the detailed raw payload with the thin one.
 */

import { sportGroup } from "@/lib/activity-types";

/**
 * Columns both the athlete (PATCH /api/activities/[id]) and the Strava upsert
 * write. Only these are ever recorded in Activity.userEditedFields — `notes`
 * is Brocco-only and needs no protection.
 */
export const STRAVA_OWNED_EDITABLE_FIELDS = [
  "name",
  "activityType",
  "distanceKm",
  "durationMin",
  "avgPacePerKm",
  "paceSecondsPerKm",
  "perceivedEffort",
  "startDate",
  "startDateLocal",
] as const;

/** Strava marks its payloads: resource_state 3 = detail, 2 = summary. */
export function isDetailPayload(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as Record<string, unknown>;
  if (typeof r.resource_state === "number") return r.resource_state >= 3;
  // No marker (should not happen with real Strava data): only the detail
  // endpoint returns per-km splits.
  return Array.isArray(r.splits_metric);
}

function comparable(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  // Prisma.Decimal (and anything else numeric-like) compares by value.
  const n = Number(v as { toString(): string });
  return Number.isNaN(n) ? String(v) : n;
}

/**
 * Which Strava-owned columns does this PATCH actually change? Compared by
 * value, because the edit sheet sends the whole form back: adding a note
 * must not "lock" a name the athlete never touched.
 */
export function changedStravaOwnedFields(
  existing: Record<string, unknown>,
  patch: Record<string, unknown>
): string[] {
  return STRAVA_OWNED_EDITABLE_FIELDS.filter(
    (f) => f in patch && patch[f] !== undefined && comparable(patch[f]) !== comparable(existing[f])
  );
}

/** Union, order-stable, no duplicates. */
export function mergeEditedFields(previous: readonly string[] | null | undefined, added: readonly string[]): string[] {
  return Array.from(new Set([...(previous ?? []), ...added]));
}

export interface ExistingActivityState {
  /** Activity.userEditedFields of the stored row. */
  userEditedFields: readonly string[] | null | undefined;
  /** Whether the stored rawData came from the detail endpoint. */
  rawDataIsDetail: boolean;
}

/**
 * Reduce the full set of incoming column values to the ones the update may
 * write. Keys that are dropped keep their stored value.
 */
export function stravaUpdateFor<T extends Record<string, unknown>>(
  incoming: T,
  existing: ExistingActivityState,
  incomingIsDetail: boolean
): Partial<T> {
  const edited = new Set(existing.userEditedFields ?? []);
  const out: Partial<T> = {};
  for (const key of Object.keys(incoming) as Array<keyof T & string>) {
    const value = incoming[key];
    // The athlete's correction wins over whatever Strava says now.
    if (edited.has(key)) continue;
    // Absent in this payload is not the same as "cleared on Strava".
    if (value === undefined) continue;
    if ((key === "calories" || key === "perceivedEffort") && value === null) continue;
    // Never trade a detailed raw payload for a summary one.
    if (key === "rawData" && !incomingIsDetail && existing.rawDataIsDetail) continue;
    out[key] = value;
  }
  return out;
}

export interface SessionFacts {
  activityType: string;
  startDateLocal: Date;
  durationMin: number;
  distanceKm: number | null;
}

/** How far apart two recordings of one session may start (watch started late, timer started early). */
const TWIN_START_TOLERANCE_MS = 60 * 60 * 1000;

/** "Done" and undated logs are stamped 12:00:00 sharp: a day, not a time. */
function hasNoRealTime(d: Date): boolean {
  return d.getUTCHours() === 12 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
}

/**
 * Do these two describe the same session? Same sport, close in time (or one
 * without a real time), and nothing that contradicts it: distances within a
 * quarter of each other, and — where only the day is known — a duration that
 * is at least in the same league. Two runs on one day must stay two runs.
 * Callers only pass rows of the same day.
 */
export function isSameSession(a: SessionFacts, b: SessionFacts): boolean {
  if (sportGroup(a.activityType) !== sportGroup(b.activityType)) return false;
  if (a.distanceKm && b.distanceKm && Math.abs(a.distanceKm - b.distanceKm) > 0.25 * Math.max(a.distanceKm, b.distanceKm)) return false;
  if (hasNoRealTime(a.startDateLocal) || hasNoRealTime(b.startDateLocal)) {
    const longer = Math.max(a.durationMin, b.durationMin);
    return Math.min(a.durationMin, b.durationMin) * 2.5 >= longer;
  }
  return Math.abs(a.startDateLocal.getTime() - b.startDateLocal.getTime()) <= TWIN_START_TOLERANCE_MS;
}

/** The hand-made row an incoming Strava activity should take over; closest start wins. */
export function pickManualTwin<T extends SessionFacts>(manual: T[], incoming: SessionFacts): T | null {
  const gap = (m: T) => Math.abs(m.startDateLocal.getTime() - incoming.startDateLocal.getTime());
  return manual.filter((m) => isSameSession(m, incoming)).sort((x, y) => gap(x) - gap(y))[0] ?? null;
}
