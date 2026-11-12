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
