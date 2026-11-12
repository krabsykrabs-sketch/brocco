/**
 * Fixture checks for backend pure logic: wall-clock conversion (guided
 * sessions), plan end-date inclusion, request validation, the sliding
 * session rule and the signup gate.
 *   npx tsx scripts/dev-check-backend-validation.ts
 *
 * No database, no network (importing lib/schedule constructs a Prisma client
 * but never connects). Also run under a hostile server TZ in CI — none of
 * this may depend on the machine's timezone.
 *
 * Exits non-zero on any failure.
 */
import { wallInTimezone, wallClockDate, wallDateString, wallString, parseWall } from "../src/lib/schedule";
import { planActivityRange, activityDayKey } from "../src/lib/plan-progress";
import {
  isValidTimezone, normalizeWallInput, validateName, parseDateInput, intField, textField,
  isPublicHttpsEndpoint, declaredBodyTooLarge, parseEventInput,
} from "../src/lib/validation";
import { sessionNeedsRefresh, SESSION_MAX_AGE_S } from "../src/lib/session-options";
import { signupAccessCode } from "../src/lib/env";

let failures = 0;
function expect(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ✓ ${name}`);
  else { console.error(`  ✗ ${name}\n    expected ${e}\n    got      ${a}`); failures++; }
}

console.log("Wall-clock conversion (guided workout sessions)");
{
  // 00:20 in Berlin on Wed 11 Nov (CET, UTC+1) is still 23:20 UTC on the 10th.
  const berlinAfterMidnight = new Date("2026-11-10T23:20:00.000Z");
  expect("Berlin just after midnight → wall string", wallInTimezone(berlinAfterMidnight, "Europe/Berlin"), "2026-11-11T00:20");
  expect("…is stored on the 11th, not the UTC 10th", activityDayKey(wallClockDate(berlinAfterMidnight, "Europe/Berlin")), "2026-11-11");
  expect("…the old code (raw instant) put it on the 10th", activityDayKey(berlinAfterMidnight), "2026-11-10");

  // Berlin summer time (CEST, UTC+2): 00:30 on 1 July is 22:30 UTC on 30 June.
  const berlinSummer = new Date("2026-06-30T22:30:00.000Z");
  expect("Berlin summer-time midnight", wallString(wallClockDate(berlinSummer, "Europe/Berlin")), "2026-07-01T00:30");

  // 21:30 in Los Angeles on Tue 10 Nov (PST, UTC-8) is 05:30 UTC on the 11th.
  const laEvening = new Date("2026-11-11T05:30:00.000Z");
  expect("US-west evening → wall string", wallInTimezone(laEvening, "America/Los_Angeles"), "2026-11-10T21:30");
  expect("…is stored on the 10th, not the UTC 11th", activityDayKey(wallClockDate(laEvening, "America/Los_Angeles")), "2026-11-10");
  expect("…the old code (raw instant) put it on the 11th", activityDayKey(laEvening), "2026-11-11");

  // US-west during daylight time (PDT, UTC-7).
  expect("US-west summer evening", wallInTimezone(new Date("2026-07-05T04:45:00.000Z"), "America/Los_Angeles"), "2026-07-04T21:45");

  expect("midnight renders as 00, never 24", wallInTimezone(new Date("2026-11-10T23:00:00.000Z"), "Europe/Berlin"), "2026-11-11T00:00");
  expect("UTC is the identity", wallInTimezone(new Date("2026-03-01T12:34:56.000Z"), "UTC"), "2026-03-01T12:34");
  expect("unknown zone falls back to UTC instead of throwing", wallInTimezone(new Date("2026-03-01T12:34:00.000Z"), "Not/AZone"), "2026-03-01T12:34");
  expect("wallClockDate round-trips through wallString", wallString(wallClockDate(laEvening, "America/Los_Angeles")), "2026-11-10T21:30");
}

console.log("Plan tab: the plan's last day is included");
{
  const start = parseWall("2026-09-07");
  const end = parseWall("2026-11-15"); // final day, stored at 00:00
  const range = planActivityRange(start, end);
  const inRange = (iso: string) => { const d = new Date(iso); return d >= range.gte && d < range.lt; };
  expect("race-day morning run is inside", inRange("2026-11-15T09:00:00.000Z"), true);
  expect("last second of the last day is inside", inRange("2026-11-15T23:59:59.999Z"), true);
  expect("…which the old `<= endDate` excluded", new Date("2026-11-15T09:00:00.000Z") <= end, false);
  expect("midnight after the last day is outside", inRange("2026-11-16T00:00:00.000Z"), false);
  expect("first day at 00:00 is inside", inRange("2026-09-07T00:00:00.000Z"), true);
  expect("day before the start is outside", inRange("2026-09-06T23:59:59.000Z"), false);
  expect("upper bound is the day after the end", wallDateString(range.lt), "2026-11-16");
}

console.log("Timezone validation");
expect("Europe/Berlin", isValidTimezone("Europe/Berlin"), true);
expect("America/Los_Angeles", isValidTimezone("America/Los_Angeles"), true);
expect("UTC", isValidTimezone("UTC"), true);
expect("made-up zone", isValidTimezone("Mars/Olympus_Mons"), false);
expect("empty string", isValidTimezone(""), false);
expect("non-strings", [isValidTimezone(null), isValidTimezone(undefined), isValidTimezone(7), isValidTimezone({})], [false, false, false, false]);
expect("absurdly long input", isValidTimezone("A".repeat(500)), false);

console.log("Profile name");
expect("trims", validateName("  Jan  "), { ok: true, name: "Jan" });
expect("empty string rejected (never wipes the name)", validateName(""), { ok: false });
expect("whitespace only rejected", validateName("   "), { ok: false });
expect("80 chars ok", validateName("x".repeat(80)).ok, true);
expect("81 chars rejected", validateName("x".repeat(81)).ok, false);
expect("non-string rejected", [validateName(null).ok, validateName(42).ok, validateName({}).ok], [false, false, false]);

console.log("Dates");
expect("date-only goal date", parseDateInput("2027-04-18")?.toISOString(), "2027-04-18T00:00:00.000Z");
expect("full ISO string", parseDateInput("2027-04-18T00:00:00.000Z")?.toISOString(), "2027-04-18T00:00:00.000Z");
expect("garbage", parseDateInput("next spring"), null);
expect("Feb 30 does not roll into March", parseDateInput("2027-02-30"), null);
expect("non-string", [parseDateInput(20270418), parseDateInput(null)], [null, null]);
expect("wall date", normalizeWallInput("2026-11-11"), "2026-11-11");
expect("wall date-time", normalizeWallInput("2026-11-11T15:00"), "2026-11-11T15:00");
expect("seconds are dropped", normalizeWallInput("2026-11-11T15:00:30"), "2026-11-11T15:00");
expect("leap day in a leap year", normalizeWallInput("2028-02-29"), "2028-02-29");
expect("leap day in a common year", normalizeWallInput("2026-02-29"), null);
expect("hour 25", normalizeWallInput("2026-11-11T25:00"), null);
expect("month 13", normalizeWallInput("2026-13-01"), null);
expect("free text", normalizeWallInput("tomorrow"), null);
expect("number", normalizeWallInput(20261111), null);

console.log("Numbers and text");
expect("int in range", intField("15", 0, 100), 15);
expect("not sent", intField(undefined, 0, 100), undefined);
expect("null / empty = cleared", [intField(null, 0, 100), intField("", 0, 100)], [null, null]);
expect("non-numeric", intField("abc", 0, 100), "invalid");
expect("fraction", intField(1.5, 0, 100), "invalid");
expect("out of range", [intField(-1, 0, 100), intField(101, 0, 100)], ["invalid", "invalid"]);
expect("object", intField({}, 0, 100), "invalid");
expect("text trimmed", textField("  hi ", 10), "hi");
expect("text too long", textField("x".repeat(11), 10), "invalid");
expect("text wrong type", textField(5, 10), "invalid");

console.log("Event bodies");
{
  const ok = parseEventInput({ title: " Dentist ", start: "2026-11-12T09:30", end: null, recurrenceInterval: 1, recurrenceUntil: null, reminderMinutes: 30, location: null, notes: null }, "create");
  expect("the calendar form's payload passes", ok, { ok: true, input: { title: "Dentist", location: null, notes: null, start: "2026-11-12T09:30", end: null, recurrenceInterval: 1, recurrenceUntil: null, reminderMinutes: 30 } });
  expect("missing start on create", parseEventInput({ title: "x" }, "create").ok, false);
  expect("missing title on create", parseEventInput({ start: "2026-11-12" }, "create").ok, false);
  expect("unparsable start", parseEventInput({ title: "x", start: "soon" }, "create").ok, false);
  expect("unparsable end", parseEventInput({ title: "x", start: "2026-11-12", end: "later" }, "create").ok, false);
  expect("non-numeric interval", parseEventInput({ title: "x", start: "2026-11-12", recurrenceInterval: "weekly" }, "create").ok, false);
  expect("zero interval keeps meaning 1", parseEventInput({ title: "x", start: "2026-11-12", recurrenceInterval: 0 }, "create"), { ok: true, input: { title: "x", start: "2026-11-12", recurrenceInterval: 1 } });
  expect("non-numeric count", parseEventInput({ title: "x", start: "2026-11-12", recurrenceCount: "ten" }, "create").ok, false);
  expect("non-numeric reminder", parseEventInput({ title: "x", start: "2026-11-12", reminderMinutes: "soon" }, "create").ok, false);
  expect("bad recurrenceUntil", parseEventInput({ title: "x", start: "2026-11-12", recurrenceUntil: "2026-02-31" }, "create").ok, false);
  expect("update: nothing sent is fine", parseEventInput({}, "update"), { ok: true, input: {} });
  expect("update: only what was sent comes back", parseEventInput({ reminderMinutes: null }, "update"), { ok: true, input: { reminderMinutes: null } });
  expect("update: empty title rejected", parseEventInput({ title: "  " }, "update").ok, false);
  expect("update: bad start rejected", parseEventInput({ start: "x" }, "update").ok, false);
  expect("null / array / string bodies", [parseEventInput(null, "create").ok, parseEventInput([], "update").ok, parseEventInput("x", "update").ok], [false, false, false]);
}

console.log("Push endpoints");
expect("FCM", isPublicHttpsEndpoint("https://fcm.googleapis.com/fcm/send/abc123"), true);
expect("Mozilla autopush", isPublicHttpsEndpoint("https://updates.push.services.mozilla.com/wpush/v2/gAAAA"), true);
expect("Apple", isPublicHttpsEndpoint("https://web.push.apple.com/QGk"), true);
expect("Windows WNS", isPublicHttpsEndpoint("https://db5p.notify.windows.com/w/?token=abc"), true);
expect("http", isPublicHttpsEndpoint("http://fcm.googleapis.com/fcm/send/abc"), false);
expect("localhost", isPublicHttpsEndpoint("https://localhost/push"), false);
expect("IPv4 literal", isPublicHttpsEndpoint("https://10.0.0.5/push"), false);
expect("loopback", isPublicHttpsEndpoint("https://127.0.0.1:443/push"), false);
expect("cloud metadata address", isPublicHttpsEndpoint("https://169.254.169.254/latest/meta-data"), false);
expect("decimal-encoded IPv4", isPublicHttpsEndpoint("https://2130706433/"), false);
expect("hex-encoded IPv4", isPublicHttpsEndpoint("https://0x7f000001/"), false);
expect("IPv6 literal", isPublicHttpsEndpoint("https://[::1]/push"), false);
expect("single-label internal host", isPublicHttpsEndpoint("https://postgres/push"), false);
expect(".internal / .local names", [isPublicHttpsEndpoint("https://db.internal/x"), isPublicHttpsEndpoint("https://nas.local/x")], [false, false]);
expect("credentials in URL", isPublicHttpsEndpoint("https://user:pw@fcm.googleapis.com/x"), false);
expect("odd port", isPublicHttpsEndpoint("https://fcm.googleapis.com:8443/x"), false);
expect("not a URL / not a string", [isPublicHttpsEndpoint("nope"), isPublicHttpsEndpoint(null), isPublicHttpsEndpoint(12)], [false, false, false]);

console.log("Body-size pre-check");
expect("over the cap", declaredBodyTooLarge("26214401", 26214400), true);
expect("at the cap", declaredBodyTooLarge("26214400", 26214400), false);
expect("no header → fall through to the post-read check", declaredBodyTooLarge(null, 100), false);
expect("unparsable header", declaredBodyTooLarge("abc", 100), false);

console.log("Sliding sessions");
{
  const now = Date.UTC(2026, 10, 11, 12, 0, 0);
  const day = 86_400_000;
  expect("max age is 30 days", SESSION_MAX_AGE_S, 30 * 86400);
  expect("cookie from before sliding sessions (no timestamp) is refreshed", sessionNeedsRefresh(undefined, now), true);
  expect("fresh cookie is left alone", sessionNeedsRefresh(now - 60_000, now), false);
  expect("14 days old: not yet", sessionNeedsRefresh(now - 14 * day, now), false);
  expect("16 days old: past half-life", sessionNeedsRefresh(now - 16 * day, now), true);
  expect("timestamp from the future is re-issued", sessionNeedsRefresh(now + 10 * day, now), true);
  expect("garbage timestamp is re-issued", [sessionNeedsRefresh("yesterday", now), sessionNeedsRefresh(NaN, now)], [true, true]);
}

console.log("Signup gate");
expect("production, unset → closed", signupAccessCode({ NODE_ENV: "production" }), null);
expect("production, blank → closed", signupAccessCode({ NODE_ENV: "production", SIGNUP_ACCESS_CODE: "   " }), null);
expect("production, set → that code", signupAccessCode({ NODE_ENV: "production", SIGNUP_ACCESS_CODE: " s3cret " }), "s3cret");
expect("development, unset → dev default", signupAccessCode({ NODE_ENV: "development" }), "brocco2026");
expect("development, set → that code", signupAccessCode({ NODE_ENV: "development", SIGNUP_ACCESS_CODE: "abc" }), "abc");

if (failures > 0) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log("\nAll backend validation checks passed");
