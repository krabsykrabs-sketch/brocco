import { EN, type DictKey } from "@/lib/dict";

type T = (key: DictKey) => string;

/** Minutes as "1h 05m" / "42m", with the unit letters from the dictionary. */
export function formatDuration(mins: number, t: T): string {
  const total = Math.round(mins);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hu = t("history.hoursShort");
  const mu = t("history.minutesShort");
  return h > 0 ? `${h}${hu} ${m}${mu}` : `${m}${mu}`;
}

/** Seconds as "m:ss", or "h:mm:ss" from an hour up. */
export function formatClock(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    : `${m}:${String(r).padStart(2, "0")}`;
}

/** Seconds per km as "5:12/km". */
export function formatPace(secPerKm: number): string {
  return `${formatClock(secPerKm)}/km`;
}

/**
 * Strava-style activity types ("TrailRun", "WeightTraining") in the user's
 * language. Unknown types — Strava has dozens — fall back to the raw name
 * split into words, which beats showing nothing.
 */
const ACTIVITY_TYPE_KEYS: Record<string, DictKey> = {
  Run: "actType.Run",
  TrailRun: "actType.TrailRun",
  VirtualRun: "actType.VirtualRun",
  Treadmill: "actType.Treadmill",
  Ride: "actType.Ride",
  VirtualRide: "actType.VirtualRide",
  EBikeRide: "actType.EBikeRide",
  MountainBikeRide: "actType.MountainBikeRide",
  GravelRide: "actType.GravelRide",
  Swim: "actType.Swim",
  Hike: "actType.Hike",
  Walk: "actType.Walk",
  WeightTraining: "actType.WeightTraining",
  Workout: "actType.Workout",
  RockClimbing: "actType.RockClimbing",
  Yoga: "actType.Yoga",
  Pilates: "actType.Pilates",
  Rowing: "actType.Rowing",
  Elliptical: "actType.Elliptical",
  AlpineSki: "actType.AlpineSki",
  NordicSki: "actType.NordicSki",
  BackcountrySki: "actType.BackcountrySki",
  Crossfit: "actType.Crossfit",
  HighIntensityIntervalTraining: "actType.HIIT",
};

export function activityTypeLabel(type: string, t: T): string {
  const key = ACTIVITY_TYPE_KEYS[type];
  if (key) return t(key);
  return type.replace(/([a-z])([A-Z])/g, "$1 $2");
}

/**
 * Planned-workout types ("easy", "race_pace", "cross_training"…) in the user's
 * language — the same `calendar.workoutType.*` strings the calendar uses.
 */
export function workoutTypeLabel(type: string, t: T): string {
  const key = `calendar.workoutType.${type}`;
  return key in EN ? t(key as DictKey) : type.replace(/_/g, " ");
}
