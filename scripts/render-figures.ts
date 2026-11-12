/**
 * Exercise figure review + check (dev-only).
 *
 *   npx tsx scripts/render-figures.ts --check             # structural checks, run in CI
 *   npx tsx scripts/render-figures.ts --sheet out/        # contact sheets of every figure
 *   npx tsx scripts/render-figures.ts --sheet out/ --only squats,plank
 *   npx tsx scripts/render-figures.ts --missing           # registry exercises with no figure yet
 *
 * A sheet row is one exercise: every frame in order, then the halfway pose of
 * each transition (to see that nothing folds the wrong way mid-movement).
 */
import { mkdirSync } from "fs";
import sharp from "sharp";
import { EXERCISE_FIGURES } from "../src/lib/exercise-figures";
import { blendPose, figureProblems, figureSvg } from "../src/lib/exercise-figure";
import { EXERCISE_ART, SAME_PICTURE } from "../src/lib/exercise-art";

const a = process.argv.slice(2);
const get = (f: string) => (a.includes(f) ? a[a.indexOf(f) + 1] : undefined);
const only = get("--only")?.split(",").map((s) => s.trim()).filter(Boolean);

function missing(): string[] {
  return EXERCISE_ART.filter((e) => !SAME_PICTURE[e.slug] && !EXERCISE_FIGURES[e.slug]).map((e) => e.slug);
}

function check(): boolean {
  let ok = true;
  const known = new Set(EXERCISE_ART.map((e) => e.slug));
  for (const [slug, def] of Object.entries(EXERCISE_FIGURES)) {
    if (!known.has(slug)) { console.error(`✗ ${slug}: not an exercise in the registry`); ok = false; }
    for (const p of figureProblems(def)) { console.error(`✗ ${slug}: ${p}`); ok = false; }
  }
  console.log(`${Object.keys(EXERCISE_FIGURES).length} figures, ${missing().length} exercises still without one`);
  return ok;
}

async function sheet(dir: string) {
  mkdirSync(dir, { recursive: true });
  const slugs = Object.keys(EXERCISE_FIGURES).filter((s) => !only || only.includes(s));
  const CELL = 230, LABEL = 22, COLS = 5, PER = 6;
  for (let page = 0; page * PER < slugs.length; page++) {
    const chunk = slugs.slice(page * PER, (page + 1) * PER);
    const comps: sharp.OverlayOptions[] = [];
    for (let r = 0; r < chunk.length; r++) {
      const def = EXERCISE_FIGURES[chunk[r]];
      const y = r * (CELL + LABEL);
      const problems = figureProblems(def);
      const label = `<svg xmlns="http://www.w3.org/2000/svg" width="${COLS * CELL}" height="${LABEL}"><rect width="100%" height="100%" fill="${problems.length ? "#a33" : "#26301a"}"/><text x="6" y="16" font-family="sans-serif" font-size="14" fill="#fff">${chunk[r]}${problems.length ? ` — ${problems[0].replace(/[<&>]/g, "")}` : ""}</text></svg>`;
      comps.push({ input: Buffer.from(label), left: 0, top: y });
      const cells = [...def.frames];
      for (let i = 0; i < def.frames.length - 1; i++) cells.push(blendPose(def.frames[i], def.frames[i + 1], 0.5));
      for (let c = 0; c < Math.min(COLS, cells.length); c++) {
        const bg = c < def.frames.length ? "#faf6ea" : "#eee9d8";
        const png = await sharp(Buffer.from(figureSvg(def, cells[c], { size: CELL - 6, background: bg }))).resize(CELL - 6, CELL - 6, { fit: "contain", background: bg }).png().toBuffer();
        comps.push({ input: png, left: c * CELL + 3, top: y + LABEL + 3 });
      }
    }
    await sharp({ create: { width: COLS * CELL, height: chunk.length * (CELL + LABEL), channels: 3, background: "#ffffff" } })
      .composite(comps).jpeg({ quality: 85 }).toFile(`${dir}/figures-${String(page + 1).padStart(2, "0")}.jpg`);
  }
  console.log(`${slugs.length} figures → ${dir}`);
}

async function main() {
  if (a.includes("--missing")) return void console.log(missing().join("\n"));
  if (a.includes("--sheet")) await sheet(get("--sheet") || ".figure-sheets");
  if (a.includes("--check") || !a.includes("--sheet")) if (!check()) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
