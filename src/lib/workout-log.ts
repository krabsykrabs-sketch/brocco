"use client";

import { apiFetch } from "@/lib/use-api";

/**
 * Finished workouts on their way to the server. A finish used to be one
 * unrepeatable request: in a gym basement without signal the session was
 * simply gone. Every log is written to localStorage first and only removed
 * once the server has it; whatever is left is sent again when the phone is
 * back online or the app is next opened (WorkoutLogSync).
 *
 * Sending twice is safe: the server treats the same start time as the same
 * session and answers with the row it already has.
 */

const KEY = "brocco_pending_workout_logs";
/** The server refuses to date a session further back than this. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface WorkoutLog {
  workoutId: string | null;
  title: string;
  kind: "sc" | "yoga";
  durationMin: number;
  completed: boolean;
  bailedAtExercise?: number;
  startedAtMs: number;
  finishedAtMs: number;
}

export interface WorkoutLogResult {
  sessionId: string | null;
  activityId: string | null;
}

function read(): WorkoutLog[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(list)) return [];
    return list.filter((l) => l && typeof l.startedAtMs === "number" && Date.now() - l.startedAtMs < MAX_AGE_MS);
  } catch {
    return [];
  }
}

function write(list: WorkoutLog[]) {
  try {
    if (list.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable — the request still goes out, it just can't be repeated */
  }
}

const same = (a: WorkoutLog, b: WorkoutLog) => a.startedAtMs === b.startedAtMs && a.completed === b.completed;

export function hasPendingWorkoutLogs(): boolean {
  return read().length > 0;
}

/** On logout: the next account on this phone must not inherit them. */
export function clearPendingWorkoutLogs() {
  write([]);
}

/** Back online, the finish screen and the background sync both reach for the same log: one request, two waiters. */
const inFlight = new Map<string, Promise<WorkoutLogResult>>();

function send(log: WorkoutLog): Promise<WorkoutLogResult> {
  const key = `${log.startedAtMs}|${log.completed}`;
  let request = inFlight.get(key);
  if (!request) {
    request = post(log).finally(() => inFlight.delete(key));
    inFlight.set(key, request);
  }
  return request;
}

async function post(log: WorkoutLog): Promise<WorkoutLogResult> {
  const res = await apiFetch("/api/guided-workouts/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(log),
    keepalive: true,
  });
  // A 4xx other than "log in again" / "slow down" will never succeed; keeping it would retry forever.
  const hopeless = res.status >= 400 && res.status < 500 && ![401, 403, 408, 429].includes(res.status);
  if (res.ok || hopeless) write(read().filter((l) => !same(l, log)));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = await res.json().catch(() => ({}));
  return { sessionId: d.sessionId ?? null, activityId: d.activityId ?? null };
}

/** Store, then send. Rejects when it didn't get through — it stays stored for later. */
export function logWorkout(log: WorkoutLog): Promise<WorkoutLogResult> {
  write([...read().filter((l) => !same(l, log)), log]);
  return send(log);
}

let flushing = false;
/** Send everything still waiting. Returns how many got through. */
export async function flushWorkoutLogs(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const log of read()) {
      try {
        await send(log);
        sent++;
      } catch {
        // Still offline, or the server is down: leave the rest for next time.
        break;
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
