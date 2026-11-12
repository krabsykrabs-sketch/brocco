import type { useT } from "@/app/features-provider";
import type { Features } from "@/lib/features";
import { ApiError, apiJson, jsonInit, mutateApi, refreshApi } from "@/lib/use-api";

/**
 * What every settings section shares: the profile's shape, and the one way
 * sections change it.
 *
 * The profile lives in the useApi cache under PROFILE_URL — page.tsx loads it
 * and hands it down; sections never keep their own copy of a server value.
 * A section that changes something calls `patchProfile` (optimistically, or
 * once the server has agreed), so the other sections, other screens and the
 * next visit all see it.
 */

export type T = ReturnType<typeof useT>;

export const PROFILE_URL = "/api/profile";

export interface ProfileData {
  name: string;
  email: string;
  stravaConnected: boolean;
  stravaAthleteId: string | null;
  stravaLastSyncAt: string | null;
  stravaLastSyncError: string | null;
  stravaNeedsReconnect: boolean;
  intervalsConnected: boolean;
  intervalsAthleteId: string | null;
  timezone: string;
  language: string | null;
  primarySport: string | null;
  goalRace: string | null;
  goalTime: string | null;
  goalRaceDate: string | null;
  hrMaxBpm: number | null;
  features?: Features;
  icsFeedUrl?: string | null;
}

/**
 * Merge `patch` into the cached profile. Returns the values those same keys
 * had before, so a failed request can put exactly them back — and nothing
 * else — with a second `patchProfile(before)`.
 */
export function patchProfile(patch: Partial<ProfileData>): Partial<ProfileData> {
  const before: Record<string, unknown> = {};
  mutateApi<ProfileData>(PROFILE_URL, (p) => {
    if (!p) return p;
    for (const k of Object.keys(patch)) before[k] = (p as unknown as Record<string, unknown>)[k];
    return { ...p, ...patch };
  });
  return before as Partial<ProfileData>;
}

/** PUT /api/profile with just these fields. Throws ApiError carrying the server's message. */
export function putProfile(body: Record<string, unknown>): Promise<unknown> {
  return apiJson(PROFILE_URL, jsonInit("PUT", body));
}

/**
 * Re-read the profile after a change went through. Besides picking up what
 * the server normalised, this cancels any GET that was already in flight when
 * the change was made — its answer predates the change and would otherwise
 * land on top of it and show the old value again.
 */
export function resyncProfile() {
  void refreshApi(PROFILE_URL);
}

/**
 * Text for a failed request: the server's own words when it answered,
 * `answered` when it answered without any, `unreachable` when it never did.
 */
export function failureText(e: unknown, answered: string, unreachable: string = answered): string {
  if (e instanceof ApiError && e.status > 0) return e.message || answered;
  return unreachable;
}
