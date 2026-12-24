/**
 * Fixture check for what a Strava re-import may overwrite
 * (src/lib/strava-merge.ts).
 *   npx tsx scripts/dev-check-strava-merge.ts
 *
 * No database, no network. Exits non-zero on any failure.
 */
import { isSameSession, pickManualTwin } from "../src/lib/strava-merge";
import {
  isDetailPayload,
  stravaUpdateFor,
  changedStravaOwnedFields,
  mergeEditedFields,
} from "../src/lib/strava-merge";

let failures = 0;
function expect(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) console.log(`  ✓ ${name}`);
  else { console.error(`  ✗ ${name}\n    expected ${e}\n    got      ${a}`); failures++; }
}

console.log("Detail vs summary payloads");
expect("resource_state 3 is detail", isDetailPayload({ id: 1, resource_state: 3 }), true);
expect("resource_state 2 is summary", isDetailPayload({ id: 1, resource_state: 2 }), false);
expect("resource_state 2 wins even with splits present", isDetailPayload({ resource_state: 2, splits_metric: [] }), false);
expect("no marker but per-km splits → detail", isDetailPayload({ id: 1, splits_metric: [{}] }), true);
expect("no marker, no splits → summary", isDetailPayload({ id: 1 }), false);
expect("null / non-object → not detail", [isDetailPayload(null), isDetailPayload(undefined), isDetailPayload("x")], [false, false, false]);

// What storeStravaActivity builds from a payload.
const detailRaw = { id: 7, resource_state: 3, calories: 512, splits_metric: [{ split: 1 }] };
const summaryRaw = { id: 7, resource_state: 2 };
const fromDetail = {
  name: "Morning Run", activityType: "Run", distanceKm: 10.02, durationMin: 52.5,
  avgPacePerKm: "5:14/km", paceSecondsPerKm: 314, avgHeartRate: 151,
  calories: 512 as number | null, perceivedEffort: 6 as number | null,
  startDateLocal: new Date("2026-11-03T07:10:00.000Z"),
  splits: [{ split: 1 }] as object | undefined, rawData: detailRaw as object,
};
const fromSummary = {
  ...fromDetail, name: "Morning Run (renamed on Strava)",
  calories: null, perceivedEffort: null, splits: undefined, rawData: summaryRaw as object,
};

console.log("Summary pass over a row stored from the detail endpoint");
{
  const u = stravaUpdateFor(fromSummary, { userEditedFields: [], rawDataIsDetail: true }, false);
  expect("calories not nulled", "calories" in u, false);
  expect("perceivedEffort not nulled", "perceivedEffort" in u, false);
  expect("detailed rawData kept", "rawData" in u, false);
  expect("splits untouched when absent", "splits" in u, false);
  expect("ordinary fields still follow Strava", [u.name, u.distanceKm, u.avgHeartRate], ["Morning Run (renamed on Strava)", 10.02, 151]);
}

console.log("Summary pass over a row that only ever had a summary");
{
  const u = stravaUpdateFor(fromSummary, { userEditedFields: [], rawDataIsDetail: false }, false);
  expect("summary rawData may replace summary rawData", u.rawData, summaryRaw);
  expect("still no nulling of calories", "calories" in u, false);
}

console.log("Detail pass (webhook)");
{
  const u = stravaUpdateFor(fromDetail, { userEditedFields: [], rawDataIsDetail: false }, true);
  expect("writes calories, RPE, splits and rawData", [u.calories, u.perceivedEffort, u.splits, u.rawData], [512, 6, [{ split: 1 }], detailRaw]);
  const u2 = stravaUpdateFor({ ...fromDetail, calories: null, perceivedEffort: null }, { userEditedFields: [], rawDataIsDetail: true }, true);
  expect("a null in a detail payload still does not erase a stored value", ["calories" in u2, "perceivedEffort" in u2], [false, false]);
  expect("detail rawData replaces detail rawData", "rawData" in u2, true);
}

console.log("Fields the athlete edited stay theirs");
{
  const edited = ["distanceKm", "avgPacePerKm", "paceSecondsPerKm", "perceivedEffort"];
  const u = stravaUpdateFor(fromDetail, { userEditedFields: edited, rawDataIsDetail: true }, true);
  expect("edited fields are skipped", edited.map((f) => f in u), [false, false, false, false]);
  expect("unedited fields still update", [u.name, u.durationMin, u.calories], ["Morning Run", 52.5, 512]);
  expect("input object is not mutated", fromDetail.distanceKm, 10.02);
  const none = stravaUpdateFor(fromDetail, { userEditedFields: null, rawDataIsDetail: false }, true);
  expect("null userEditedFields (row from before the column) behaves as none", Object.keys(none).length, Object.keys(fromDetail).length);
}

console.log("Which fields a PATCH actually changed");
{
  // Shaped like a Prisma row: Decimal-ish objects for numerics.
  const dec = (n: number) => ({ toString: () => String(n) });
  const row = {
    name: "Morning Run", activityType: "Run", distanceKm: dec(10.02), durationMin: dec(52.5),
    avgPacePerKm: "5:14/km", paceSecondsPerKm: 314, perceivedEffort: null, notes: null,
    startDate: new Date("2026-11-03T06:10:00.000Z"), startDateLocal: new Date("2026-11-03T07:10:00.000Z"),
  };
  expect(
    "whole form re-sent with one real change → only that field",
    changedStravaOwnedFields(row, { name: "Morning Run", activityType: "Run", distanceKm: 10.02, durationMin: 52.5, perceivedEffort: 7, notes: "legs heavy" }),
    ["perceivedEffort"]
  );
  expect(
    "distance correction also records the re-derived pace",
    changedStravaOwnedFields(row, { distanceKm: 10.5, paceSecondsPerKm: 300, avgPacePerKm: "5:00" }),
    ["distanceKm", "avgPacePerKm", "paceSecondsPerKm"]
  );
  expect("notes alone locks nothing", changedStravaOwnedFields(row, { notes: "new shoes" }), []);
  expect("same instant re-sent is not a change", changedStravaOwnedFields(row, { startDateLocal: new Date("2026-11-03T07:10:00.000Z") }), []);
  expect("moved start is a change", changedStravaOwnedFields(row, { startDateLocal: new Date("2026-11-03T18:00:00.000Z") }), ["startDateLocal"]);
  expect("clearing a value that was already null is not a change", changedStravaOwnedFields(row, { perceivedEffort: null }), []);
  expect("clearing the distance is a change", changedStravaOwnedFields(row, { distanceKm: null }), ["distanceKm"]);
  expect("undefined keys are ignored", changedStravaOwnedFields(row, { name: undefined }), []);
}

console.log("Accumulating edited fields");
expect("union without duplicates, order kept", mergeEditedFields(["name", "distanceKm"], ["distanceKm", "perceivedEffort"]), ["name", "distanceKm", "perceivedEffort"]);
expect("null previous", mergeEditedFields(null, ["name"]), ["name"]);

console.log("One session, two recordings");
{
  const at = (hhmm: string) => new Date(`2026-11-03T${hhmm}:00.000Z`);
  const run = (hhmm: string, km: number | null, min: number) => ({ activityType: "Run", startDateLocal: at(hhmm), distanceKm: km, durationMin: min });
  const strength = (hhmm: string, min: number, activityType = "WeightTraining") => ({ activityType, startDateLocal: at(hhmm), distanceKm: null, durationMin: min });
  expect("workout timer + watch, 5 min apart", isSameSession(strength("18:00", 40), strength("18:05", 38, "Workout")), true);
  expect('ticked off with "Done" (noon stamp)', isSameSession(strength("12:00", 45), strength("18:05", 38)), true);
  expect("another sport", isSameSession(strength("18:00", 40), strength("18:05", 38, "Yoga")), false);
  expect("morning and evening run stay two", isSameSession(run("07:00", 8, 45), run("18:00", 8, 45)), false);
  expect("undated 5 km is not the 20 km run", isSameSession(run("12:00", 5, 30), run("08:00", 20, 115)), false);
  expect("undated 10-minute log is not the 2-hour run", isSameSession(run("12:00", null, 10), run("08:00", 20, 120)), false);
  expect("trail run logged as run", isSameSession(run("08:00", 10, 60), { ...run("08:10", 10.4, 62), activityType: "TrailRun" }), true);
  expect("closest start wins", pickManualTwin([strength("17:20", 40), strength("18:00", 40)], strength("18:05", 38))?.startDateLocal.toISOString(), at("18:00").toISOString());
  expect("nothing to take over", pickManualTwin([], strength("18:05", 38)), null);
}

if (failures > 0) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log("\nAll strava-merge checks passed");
