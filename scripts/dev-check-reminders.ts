/**
 * Event reminders: when they are due, and that moving an event makes a new one.
 *   npx tsx scripts/dev-check-reminders.ts
 * Pure — no database.
 */
import { reminderDue, reminderKey, reminderPhrase, type ReminderEvent } from "../src/lib/reminder-window";

let failed = 0;
function check(name: string, ok: boolean) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
}
const ev = (over: Partial<ReminderEvent> = {}): ReminderEvent => ({
  occurrenceKey: "e1:2026-12-24", date: "2026-12-24", start: "2026-12-24T18:00",
  allDay: false, continuation: false, reminderMinutes: 15, ...over,
});
const due = (e: ReminderEvent, now: string) => reminderDue(e, now) !== null;

check("15 min before: not at 17:44", !due(ev(), "2026-12-24T17:44"));
check("15 min before: at 17:45", due(ev(), "2026-12-24T17:45"));
check("15 min before: late check at 17:59", due(ev(), "2026-12-24T17:59"));
check("15 min before: over at 18:00", !due(ev(), "2026-12-24T18:00"));

const atStart = ev({ reminderMinutes: 0 });
check("at start: not a minute early", !due(atStart, "2026-12-24T17:59"));
check("at start: fires at 18:00", due(atStart, "2026-12-24T18:00"));
check("at start: a check running late still fires", due(atStart, "2026-12-24T18:03"));
check("at start: not hours later", !due(atStart, "2026-12-24T18:10"));

const week = ev({ reminderMinutes: 7 * 1440 });
check("a week before", due(week, "2026-12-17T18:00") && !due(week, "2026-12-17T17:59"));

const allDay = ev({ allDay: true, start: "2026-12-24T00:00", reminderMinutes: 1440 });
check("all-day, day before: 09:00 the day before", due(allDay, "2026-12-23T09:00") && !due(allDay, "2026-12-23T08:59"));
check("all-day, on the day: 09:00", due({ ...allDay, reminderMinutes: 0 }, "2026-12-24T09:00"));
check("all-day never at midnight", !due({ ...allDay, reminderMinutes: 0 }, "2026-12-24T00:00"));

check("no reminder set", !due(ev({ reminderMinutes: null }), "2026-12-24T17:50"));
check("later days of a multi-day event stay quiet", !due(ev({ continuation: true }), "2026-12-24T17:50"));

check("moved event is a new reminder", reminderKey(ev()) !== reminderKey(ev({ start: "2026-12-24T20:00" })));
check("changed offset is a new reminder", reminderKey(ev()) !== reminderKey(ev({ reminderMinutes: 60 })));
check("unchanged event is the same reminder", reminderKey(ev()) === reminderKey(ev()));

const phrase = (e: ReminderEvent, now: string) => reminderPhrase(e, now, reminderDue(e, now)?.minutesLeft ?? NaN).key;
check("wording: soon", phrase(ev(), "2026-12-24T17:45") === "soon");
check("wording: now", phrase(atStart, "2026-12-24T18:00") === "now");
check("wording: tomorrow", phrase(ev({ reminderMinutes: 1440 }), "2026-12-23T18:00") === "tomorrow");
check("wording: later", phrase(week, "2026-12-17T18:00") === "later");
check("wording: all-day tomorrow", phrase(allDay, "2026-12-23T09:00") === "allDayTomorrow");

console.log(failed === 0 ? "\nALL PASSED" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
