"use client";

import type { WorkoutDefinition } from "@/lib/guided-workout";

/**
 * The workout that is running, kept in localStorage so leaving the player —
 * Android's back gesture, a tap on a notification, the OS killing the tab —
 * doesn't throw the session away. The Workouts screen offers it back; other
 * screens show a small "resume" pill.
 *
 * Only the position is stored (segment index + time left in it), never a
 * running clock: a resumed workout comes back paused, where you left it.
 */

const KEY = "brocco_active_workout";
const CHANGE_EVENT = "brocco:active-workout";
/** Older than this, it's yesterday's abandoned session, not one to pick up. */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface ActiveWorkoutSnapshot {
  v: 1;
  title: string;
  /** The definition as played — round tweaks from the preview included. */
  definition: WorkoutDefinition;
  workoutId: string | null;
  /** Segment index into flattenSegments(definition). */
  idx: number;
  /** Seconds left in that segment (timed segments only). */
  remainingSec: number | null;
  /** Exercises finished so far — for the resume card and the bail record. */
  workDone: number;
  workTotal: number;
  /** Wall-clock start, for the logged activity's date. */
  startedAtMs: number;
  /** Time actually spent in the player, for the logged duration. */
  elapsedMs: number;
  savedAtMs: number;
}

export function readActiveWorkout(): ActiveWorkoutSnapshot | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as ActiveWorkoutSnapshot;
    if (s?.v !== 1 || !s.definition?.blocks || typeof s.idx !== "number") return null;
    if (Date.now() - s.savedAtMs > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

export function saveActiveWorkout(s: Omit<ActiveWorkoutSnapshot, "v" | "savedAtMs">) {
  try {
    const had = localStorage.getItem(KEY) != null;
    localStorage.setItem(KEY, JSON.stringify({ ...s, v: 1, savedAtMs: Date.now() }));
    if (!had) window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* storage unavailable — nothing to resume, same as before */
  }
}

export function clearActiveWorkout() {
  try {
    if (localStorage.getItem(KEY) == null) return;
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* storage unavailable */
  }
}

/** Re-render when a workout starts or ends in this tab (or another one). */
export function onActiveWorkoutChange(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) cb();
  };
  window.addEventListener(CHANGE_EVENT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Throwing away an unfinished workout records the bail for history, the
 * same as Quit in the player — but only once something was actually done.
 */
export function recordBail(s: Pick<ActiveWorkoutSnapshot, "workoutId" | "title" | "workDone" | "startedAtMs" | "elapsedMs">) {
  if (s.workDone <= 0) return;
  fetch("/api/guided-workouts/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      workoutId: s.workoutId,
      title: s.title,
      durationMin: Math.max(1, Math.round(s.elapsedMs / 60000)),
      completed: false,
      bailedAtExercise: s.workDone,
      startedAtMs: s.startedAtMs,
    }),
    keepalive: true,
  }).catch(() => {});
}
