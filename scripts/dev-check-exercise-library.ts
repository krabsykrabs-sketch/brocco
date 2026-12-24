/**
 * Exercise library consistency (no DB, no network — runs in CI).
 *
 *   npx tsx scripts/dev-check-exercise-library.ts
 *
 * The library is three things keyed by one slug: a registry entry, a picture
 * (animated figure or still) and a how-to text in every language. This check
 * is what stops them drifting apart: an exercise Brocco is told it may use
 * must have all three, and every preset must only use such exercises.
 */
import { existsSync, readFileSync } from "fs";
import { EXERCISE_ART, SAME_PICTURE, ILLUSTRATED_LABELS, artEntryFor, artPathFor, isRightSide, exerciseSlug } from "../src/lib/exercise-art";
import { EXERCISE_FIGURES } from "../src/lib/exercise-figures";
import { GUIDES, guideFor } from "../src/lib/exercise-guide";
import { PRESET_WORKOUTS, CLIMBING_PRESET_WORKOUTS, YOGA_PRESET_WORKOUTS, presetsForSport, flattenSegments, validateWorkoutDefinition, estimateDurationMin, CHANGE_SEC, FLOW_CHANGE_SEC, type WorkoutDefinition } from "../src/lib/guided-workout";
import { LANGUAGES } from "../src/lib/i18n";

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`); }
}

const READY = new Set(JSON.parse(readFileSync("src/lib/exercise-art-ready.json", "utf8")) as string[]);
const canonical = EXERCISE_ART.filter((e) => !SAME_PICTURE[e.slug]);
const wc = (s: string) => s.trim().split(/\s+/).length;
const SIDE = /\b(left|right|links|rechts|linke[nrsm]?|rechte[nrsm]?)\b|izquierd|derech/i;

console.log("Registry");
ok("slugs are unique", new Set(EXERCISE_ART.map((e) => e.slug)).size === EXERCISE_ART.length);
for (const e of EXERCISE_ART) ok(`${e.slug}: label normalises to its own entry`, artEntryFor(e.label)?.slug === (SAME_PICTURE[e.slug] ?? e.slug), `"${e.label}" → ${artEntryFor(e.label)?.slug}`);
for (const [from, to] of Object.entries(SAME_PICTURE)) {
  ok(`alias ${from} → ${to} resolves`, EXERCISE_ART.some((e) => e.slug === from) && canonical.some((e) => e.slug === to));
}
ok("Brocco is not offered aliased duplicates", !ILLUSTRATED_LABELS.some((l) => SAME_PICTURE[exerciseSlug(l)]));

console.log("Pictures");
for (const e of canonical) ok(`${e.slug}: has a figure or a still`, !!EXERCISE_FIGURES[e.slug] || READY.has(e.slug));
for (const slug of Object.keys(EXERCISE_FIGURES)) ok(`figure ${slug} belongs to a canonical exercise`, canonical.some((e) => e.slug === slug));

const LOOPS = JSON.parse(readFileSync("src/lib/exercise-loops.json", "utf8")) as Record<string, string>;
for (const e of canonical) ok(`${e.slug}: has an animation`, !!LOOPS[e.slug]);
for (const slug of Object.keys(LOOPS)) {
  ok(`animation ${slug} belongs to a canonical exercise`, canonical.some((e) => e.slug === slug));
  for (const f of [`${slug}.webp`, `${slug}-still.webp`]) ok(`animation file ${f} exists`, existsSync(`public/exercise-art/loops/${f}`));
}

console.log("How-to texts");
for (const lang of LANGUAGES) {
  const g = GUIDES[lang];
  for (const e of canonical) ok(`${lang}/${e.slug}: has a how-to`, !!g[e.slug]);
  for (const [slug, v] of Object.entries(g)) {
    ok(`${lang}/${slug}: is a canonical exercise`, canonical.some((e) => e.slug === slug));
    ok(`${lang}/${slug}: 2-3 steps`, v.steps.length >= 2 && v.steps.length <= 3);
    ok(`${lang}/${slug}: steps are short`, v.steps.every((s) => wc(s) <= 16), v.steps.find((s) => wc(s) > 16));
    ok(`${lang}/${slug}: cue is speakable (≤ 9 words, no full stop)`, wc(v.cue) <= 9 && !/\.$/.test(v.cue), v.cue);
    ok(`${lang}/${slug}: avoid is short`, wc(v.avoid) <= 11 && !/\.$/.test(v.avoid), v.avoid);
    // The app adds the side and mirrors the picture; the text must work for both.
    ok(`${lang}/${slug}: no left/right`, ![...v.steps, v.cue, v.avoid].some((t) => SIDE.test(t)));
  }
}

console.log("Lookup");
ok("German name finds the exercise", artEntryFor("Kniebeugen")?.slug === "squats");
ok("side suffix is ignored for lookup", artEntryFor("Side plank (right)")?.slug === "side-plank");
ok("right side is mirrored", isRightSide("Seitstütz (rechts)") && isRightSide("Plancha lateral (derecha)") && !isRightSide("Side plank (left)"));
ok("an alias gets the canonical how-to", guideFor("Pigeon stretch", null, "en") === GUIDES.en["pigeon-pose"]);
ok("shorthand finds the kettlebell exercise", artEntryFor("Goblet squat")?.slug === "kettlebell-goblet-squat" && artEntryFor("KB swings")?.slug === "kettlebell-swing");
ok("singular and plural find the same exercise", artEntryFor("TRX Y raises")?.slug === "trx-y-raise" && artEntryFor("Band deadlifts")?.slug === "band-deadlift" && artEntryFor("Kettlebell halos")?.slug === "kettlebell-halo");
ok("a name without the kit never guesses a loaded variant", artEntryFor("Chest press") === null && artEntryFor("Deadlift") === null && artEntryFor("Kettlebell") === null);
ok("plain names keep their bodyweight picture", artEntryFor("Squats")?.slug === "squats" && artEntryFor("Rows")?.slug === "inverted-rows");
ok("every label's slug is its own key", EXERCISE_ART.filter((e) => e.equipment).every((e) => exerciseSlug(e.label) === e.slug));
ok("explicit art key wins over the name", artEntryFor("Übung 3", "plank")?.slug === "plank");
ok("unknown exercise has no picture", artEntryFor("Underwater basket weaving") === null && artPathFor("Underwater basket weaving") === null);
ok("scapular pulls do not collapse onto scapular push-ups", artEntryFor("Scapular pulls")?.slug === "scapular-pulls");

console.log("Presets");
for (const src of [...PRESET_WORKOUTS, ...CLIMBING_PRESET_WORKOUTS, ...YOGA_PRESET_WORKOUTS]) {
  for (const b of src.blocks) for (const e of b.exercises) {
    if (!e.art) continue;
    const entry = artEntryFor("", e.art);
    ok(`${src.key}: "${e.art}" is drawn and explained`, !!entry && (!!EXERCISE_FIGURES[entry.slug] || READY.has(entry.slug)) && !!GUIDES.en[entry.slug]);
  }
}
for (const lang of LANGUAGES) for (const kind of ["sc", "yoga"] as const) for (const sport of ["running", "climbing"]) {
  for (const p of presetsForSport(sport, lang, kind)) {
    const v = validateWorkoutDefinition(p.definition);
    ok(`${lang}/${sport}/${p.key}: definition is valid`, v.ok);
    ok(`${lang}/${sport}/${p.key}: plays`, flattenSegments(p.definition, lang).some((s) => s.kind === "work"));
  }
}

console.log("Timeline");
// Time to change position: never less than a few seconds between two different exercises.
for (const kind of ["sc", "yoga"] as const) for (const sport of ["running", "climbing"]) for (const p of presetsForSport(sport, "en", kind)) {
  const segs = flattenSegments(p.definition, "en");
  const min = kind === "yoga" ? FLOW_CHANGE_SEC : CHANGE_SEC;
  let prev: (typeof segs)[number] | null = null;
  let pause = 0;
  let bad = "";
  for (const s of segs) {
    if (s.kind === "work") {
      const differs = !prev || prev.label !== s.label || prev.art !== s.art;
      if (differs && pause < min) bad = `${prev?.label ?? "(start)"} → ${s.label}: ${pause}s`;
      prev = s;
      pause = 0;
    } else if (s.kind === "rest" || s.kind === "prep") pause += s.seconds ?? 0;
    else pause = 0; // a warm-up is not time to get into position
  }
  ok(`${sport}/${p.key}: every different exercise has ≥ ${min}s to get into position`, !bad, bad);
  ok(`${sport}/${p.key}: change segments name what comes next`, segs.filter((s) => s.change).every((s) => !!s.nextUp));
}
const back2back: WorkoutDefinition = { blocks: [{ rounds: 2, exercises: [
  { name: "Plank", mode: "time", workSec: 30 }, { name: "Dead bug", mode: "time", workSec: 30, restSec: 2 },
  { name: "Hang", mode: "time", workSec: 7, restSec: 3 }, { name: "Hang", mode: "time", workSec: 7 },
] }] };
const b2b = flattenSegments(back2back, "en");
const seq = b2b.map((s) => `${s.kind}${s.change ? "*" : ""}:${s.seconds ?? s.reps}`).join(" ");
ok("back-to-back exercises get a change segment", /work:30 rest\*:5 work:30/.test(seq), seq);
ok("a too-short rest before a different exercise is stretched", /work:30 rest:5 work:7/.test(seq), seq);
ok("the same exercise repeated keeps its prescribed rest", /work:7 rest:3 work:7/.test(seq), seq);
ok("a new round of a different exercise gets its change", /work:7 rest\*:5 work:30/.test(seq), seq);
ok("'Get ready' already is the time before the first exercise", /^prep:10 work:30/.test(seq), seq);
const withWarmup = flattenSegments({ ...back2back, warmupSec: 60 }, "en").slice(0, 4).map((s) => `${s.kind}${s.change ? "*" : ""}`).join(" ");
ok("after a warm-up there is time to get into the first position", withWarmup === "prep warmup rest* work", withWarmup);
const flow = flattenSegments({ kind: "yoga", blocks: [{ rounds: 1, exercises: [{ name: "Downward dog", mode: "time", workSec: 30 }, { name: "Child's pose", mode: "time", workSec: 30 }] }] }, "en").map((s) => `${s.kind}${s.change ? "*" : ""}:${s.seconds}`).join(" ");
ok("a flow moves into every pose, the first included", flow === `prep:5 rest*:${FLOW_CHANGE_SEC} work:30 rest*:${FLOW_CHANGE_SEC} work:30`, flow);
ok("the duration on the card counts what the player adds", estimateDurationMin(back2back) === Math.max(1, Math.round(b2b.reduce((n, s) => n + (s.seconds ?? 0), 0) / 60)));

console.log(`\n${fail === 0 ? "ALL PASSED — " : ""}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
