/**
 * When an event reminder is due. Pure, shared by the push sender and the
 * in-app watcher so the two can't drift apart; covered by
 * scripts/dev-check-reminders.ts.
 */

/** "At start" and a late check still fire this long after the moment itself. */
export const REMINDER_GRACE_MIN = 10;
/** All-day events have no start time; their reminders count from this hour. */
export const ALL_DAY_ANCHOR = "09:00";

export interface ReminderEvent {
  occurrenceKey: string;
  date: string;
  /** Wall clock, "yyyy-MM-ddTHH:mm" (all-day events: midnight). */
  start: string;
  allDay: boolean;
  continuation: boolean;
  reminderMinutes: number | null;
}

/** Wall-clock strings are compared as if UTC — same trick as lib/schedule.ts. */
const wallMs = (wall: string) => new Date(`${wall.slice(0, 16)}:00.000Z`).getTime();

/** The moment the reminder counts back from. */
function anchorOf(e: ReminderEvent): string {
  return e.allDay ? `${e.date}T${ALL_DAY_ANCHOR}` : e.start.slice(0, 16);
}

/** Minutes until the event (0 or less once it has begun) if its reminder is due at `nowWall`, else null. */
export function reminderDue(e: ReminderEvent, nowWall: string): { minutesLeft: number } | null {
  if (e.reminderMinutes == null || e.continuation) return null;
  const now = wallMs(nowWall);
  const anchor = wallMs(anchorOf(e));
  const remindAt = anchor - e.reminderMinutes * 60_000;
  // Up to the start; a reminder AT the start has no such window, hence the grace.
  const until = Math.max(anchor, remindAt + REMINDER_GRACE_MIN * 60_000);
  if (now < remindAt || now >= until) return null;
  return { minutesLeft: Math.round((anchor - now) / 60_000) };
}

/** Identifies one reminder. Moving the event or changing the offset makes it a new one. */
export function reminderKey(e: ReminderEvent): string {
  return `${e.occurrenceKey}|${anchorOf(e)}|${e.reminderMinutes}`;
}

/** Which wording fits: a day-before reminder should not read "in 1440 min". */
export function reminderPhrase(
  e: ReminderEvent,
  nowWall: string,
  minutesLeft: number
): { key: "now" | "soon" | "today" | "tomorrow" | "later" | "allDayToday" | "allDayTomorrow"; time: string; date: string; min: number } {
  const base = { time: e.allDay ? "" : e.start.slice(11, 16), date: e.date, min: minutesLeft };
  const days = Math.round((wallMs(`${e.date}T00:00`) - wallMs(`${nowWall.slice(0, 10)}T00:00`)) / 86_400_000);
  if (days > 1) return { ...base, key: "later" };
  if (e.allDay) return { ...base, key: days === 1 ? "allDayTomorrow" : "allDayToday" };
  if (minutesLeft <= 0) return { ...base, key: "now" };
  if (minutesLeft <= 120) return { ...base, key: "soon" };
  return { ...base, key: days === 1 ? "tomorrow" : "today" };
}
