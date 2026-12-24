/**
 * Draws the exercise animations the app shows (style "app").
 * Poses: library.js (all exercises, written with the helpers in pose.js) and exercises.js (the first five, by hand).
 * Simple side views are lifted from the old pictograms by lift.js; after changing those, rebuild figures.gen.js
 * (esbuild bundle that sets window.FIGURES = EXERCISE_FIGURES from src/lib/exercise-figures).
 * Before rendering: node sheet.mjs <out.jpg> <columns> <slug>... (key poses) and node check.mjs (every frame, numbers).
 *
 *   node render.mjs still <slug> <phase,phase,...> <out.png> [style]   a row of stills — LOOK at them first
 *   node render.mjs app <slug>...                                      public/exercise-art/loops/<slug>.webp + -still.webp
 *   node render.mjs manifest                                           rewrites src/lib/exercise-loops.json (run after "app")
 *
 * Needs ffmpeg, PLAYWRIGHT=<dir with node_modules/playwright-core> and CHROME=<headless chromium>.
 * An exercise takes about half a minute; run several slugs as parallel processes, then "manifest" once.
 */
import { createRequire } from "node:module"; import { spawn, execFileSync } from "node:child_process"; import { createHash } from "node:crypto"; import path from "node:path"; import fs from "node:fs";
const here = path.dirname(new URL(import.meta.url).pathname), root = path.join(here, "../.."), outDir = path.join(root, "public/exercise-art/loops");
const [mode, ...args] = process.argv.slice(2);
if (mode === "manifest") {
  // The service worker keeps these files forever, so the URL carries a hash of the content.
  const m = {}; for (const f of fs.readdirSync(outDir).filter((f) => f.endsWith(".webp") && !f.endsWith("-still.webp")).sort()) m[f.slice(0, -5)] = createHash("sha1").update(fs.readFileSync(path.join(outDir, f))).update(fs.readFileSync(path.join(outDir, f.replace(".webp", "-still.webp")))).digest("hex").slice(0, 8);
  fs.writeFileSync(path.join(root, "src/lib/exercise-loops.json"), JSON.stringify(m, null, 2) + "\n"); console.log(m); process.exit(0);
}
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT, "x.js"))("playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage(); page.on("pageerror", (e) => console.error("PAGE", e.message.slice(0, 1500))); await page.goto("file://" + here + "/rig.html");
const frame = async (ex, style, t, w, h) => Buffer.from((await page.evaluate(([ex, style, t, w, h]) => { draw(ex, style, t, w, h); return document.getElementById("out").toDataURL("image/png"); }, [ex, style, t, w, h])).split(",")[1], "base64");
async function encode(out, extra, frames, fps) {
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "-", "-vf", "scale=600:450:flags=lanczos", ...extra, out], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((ok, no) => ff.on("close", (c) => (c ? no(new Error("ffmpeg " + c)) : ok())));
  for await (const p of frames) if (!ff.stdin.write(p)) await new Promise((r) => ff.stdin.once("drain", r));
  ff.stdin.end(); await done;
}
if (mode === "still") {
  const [ex, phases, out, style = "app"] = args, files = [];
  for (const [i, t] of phases.split(",").entries()) { const f = `${out}.${i}.png`; fs.writeFileSync(f, await frame(ex, style, +t, 640, 480)); files.push(f); }
  execFileSync("ffmpeg", ["-v", "error", "-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex", files.length > 1 ? `hstack=${files.length}` : "null", "-frames:v", "1", "-update", "1", out]); files.forEach((f) => fs.unlinkSync(f));
} else if (mode === "app") {
  fs.mkdirSync(outDir, { recursive: true });
  for (const ex of args) {
    const { seconds, fps, key, hold } = await page.evaluate((e) => ({ seconds: EXERCISES[e].seconds, fps: EXERCISES[e].fps, key: EXERCISES[e].key, hold: EXERCISES[e].hold }), ex), n = Math.round(seconds * fps), file = path.join(outDir, ex);
    await encode(`${file}-still.webp`, ["-c:v", "libwebp", "-q:v", "80", "-frames:v", "1"], (async function* () { yield await frame(ex, "app", key, 1200, 900); })(), 1);
    if (hold) { fs.copyFileSync(`${file}-still.webp`, `${file}.webp`); console.log(ex, "hold"); continue; }
    let last = "", png; const next = async (t) => { const id = await page.evaluate(([e, t]) => { const E = EXERCISES[e]; return JSON.stringify([E.frame(t), E.effort?.(t), !E.effort || E.props?.length > 2 ? t : 0]); }, [ex, t]); if (id !== last) { png = await frame(ex, "app", t, 900, 675); last = id; } return png; }; // a rest is one picture
    await encode(`${file}.webp`, ["-c:v", "libwebp_anim", "-q:v", "78", "-compression_level", "4", "-loop", "0"], (async function* () { for (let i = 0; i < n; i++) yield await next(i / n); })(), fps);
    console.log(ex, n, "frames", fs.statSync(`${file}.webp`).size, "bytes, still", fs.statSync(`${file}-still.webp`).size);
  }
}
await browser.close();
