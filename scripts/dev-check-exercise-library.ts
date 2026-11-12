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
import { readFileSync } from "fs";
import { EXERCISE_ART, SAME_PICTURE, ILLUSTRATED_LABELS, artEntryFor, artPathFor, isRightSide, exerciseSlug } from "../src/lib/exercise-art";
import { EXERCISE_FIGURES } from "../src/lib/exercise-figures";
import { GUIDES, guideFor } from "../src/lib/exercise-guide";
import { PRESET_WORKOUTS, CLIMBING_PRESET_WORKOUTS, YOGA_PRESET_WORKOUTS, presetsForSport, flattenSegments, validateWorkoutDefinition } from "../src/lib/guided-workout";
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

console.log(`\n${fail === 0 ? "ALL PASSED — " : ""}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
