/**
 * Exercise diagram generator (dev-only, run by hand).
 *
 *   npx tsx scripts/gen-exercise-art.ts --list-models        # what your key can use
 *   npx tsx scripts/gen-exercise-art.ts                      # candidates for every missing picture
 *   npx tsx scripts/gen-exercise-art.ts --only squats,plank --n 4
 *   npx tsx scripts/gen-exercise-art.ts --only-file ids.txt  # one id per line
 *   npx tsx scripts/gen-exercise-art.ts --judge              # score the candidates on disk
 *   npx tsx scripts/gen-exercise-art.ts --promote squats 2   # candidate #2 becomes the diagram
 *   npx tsx scripts/gen-exercise-art.ts --check              # registry ↔ files ↔ ready list
 *
 * A picture id is the exercise slug, or `<slug>--<view>` for an extra
 * perspective. Most exercises are NOT drawn here any more: they are animated
 * figures (src/lib/exercise-figures). Stills remain for the poses the figure
 * rig can't draw clearly — deep folds, backbends, close-ups of a hand or foot.
 *
 * Candidates land in .art-candidates/ (gitignored) with an index.html contact
 * sheet — open it, pick the ones that read clearly, promote them. Promoted art
 * is committed to public/exercise-art/ and served statically; nothing is ever
 * generated at runtime.
 *
 * Two things keep the stills readable:
 *  - every picture is drawn against a house-style reference image, so line
 *    weight and proportions stop drifting between exercises;
 *  - `--judge` shows each candidate to a vision model WITHOUT the exercise
 *    name and asks what it sees, then scores it against the pose description.
 *    A drawing that can't be recognised cold doesn't get promoted — the first
 *    library was picked by eye from three candidates and shipped a hip thrust
 *    lying face down.
 *
 * Cost: a few cents per candidate. A full library run is well under €20.
 */
import { config } from "dotenv";
import { writeFileSync, mkdirSync, existsSync, copyFileSync, readFileSync, readdirSync } from "fs";
import sharp from "sharp";
import { EXERCISE_ART, SAME_PICTURE } from "../src/lib/exercise-art";
import { EXERCISE_FIGURES } from "../src/lib/exercise-figures";

config({ quiet: true });

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image";
const JUDGE_MODEL = process.env.GEMINI_JUDGE_MODEL || "gemini-flash-latest";
const API = "https://generativelanguage.googleapis.com/v1beta";
const CAND_DIR = ".art-candidates";
const FINAL_DIR = "public/exercise-art";
const READY_JSON = "src/lib/exercise-art-ready.json";
/** The drawing every other drawing is asked to look like. */
const STYLE_REF = "scripts/art-style-ref.png";
const CONCURRENCY = 4;

/**
 * Function over aesthetics: one unmistakable pose, nothing to decode. Arrows
 * and text are excluded deliberately — image models place them unreliably, and
 * a wrong arrow on an instruction is worse than none. Motion is carried by the
 * second frame instead.
 */
const STYLE = [
  "Simple instructional exercise diagram, in exactly the drawing style of the reference image.",
  "A single generic human figure drawn as minimal line art: BOLD THICK heavy black outlines, uniform line weight, solid white fill,",
  "a plain circle for the head with NO face, no hair, no clothing detail, no muscle definition.",
  "Anatomically correct: exactly two arms and two legs, every limb clearly separated and traceable from the body to the hand or foot, no merged or missing limbs.",
  "Flat 2D vector style, even line weight throughout.",
  "Plain solid white background. No text, no letters, no numbers, no arrows, no labels, no watermark, no shading, no gradient.",
  "Draw only a single thin horizontal line for the floor.",
  "The entire figure is fully visible inside the frame with clear margin on all sides. Square image.",
].join(" ");

interface Target {
  id: string;
  label: string;
  prompt: string;
  /** Picture to draw against: the house style, or the primary frame of the same movement. */
  refFile: string;
  /** True when refFile is the same figure in another position. */
  sameFigure: boolean;
}

function allTargets(): Target[] {
  const out: Target[] = [];
  for (const e of EXERCISE_ART) {
    out.push({ id: e.slug, label: e.label, prompt: e.prompt, refFile: STYLE_REF, sameFigure: false });
    for (const v of e.views || []) {
      out.push({ id: `${e.slug}--${v.key}`, label: `${e.label} (${v.key})`, prompt: v.prompt, refFile: STYLE_REF, sameFigure: false });
    }
  }
  return out;
}

function args() {
  const a = process.argv.slice(2);
  const get = (flag: string) => {
    const i = a.indexOf(flag);
    return i >= 0 ? a[i + 1] : undefined;
  };
  const onlyFile = get("--only-file");
  const only = [
    ...(get("--only")?.split(",") ?? []),
    ...(onlyFile ? readFileSync(onlyFile, "utf8").split(/\s+/) : []),
  ].map((s) => s.trim()).filter(Boolean);
  return {
    listModels: a.includes("--list-models"),
    judge: a.includes("--judge"),
    check: a.includes("--check"),
    promote: a.includes("--promote") ? a.slice(a.indexOf("--promote") + 1, a.indexOf("--promote") + 3) : null,
    only,
    n: Number(get("--n") || 3),
    force: a.includes("--force"),
  };
}

function requireKey(): string {
  if (!API_KEY) {
    console.error("GEMINI_API_KEY is not set. Add it to .env and re-run.");
    process.exit(1);
  }
  return API_KEY;
}

async function listModels() {
  const res = await fetch(`${API}/models?key=${requireKey()}&pageSize=200`);
  if (!res.ok) {
    console.error(`Model list failed (${res.status}): ${await res.text()}`);
    process.exit(1);
  }
  const data = (await res.json()) as { models?: Array<{ name: string; displayName?: string }> };
  const image = (data.models || []).filter((m) => /image|imagen|banana/i.test(m.name));
  console.log(`\n${image.length} image-capable model(s) your key can reach:\n`);
  for (const m of image) console.log(`  ${m.name.replace("models/", "")}\t${m.displayName || ""}`);
  console.log(`\nSet the one you want:  GEMINI_IMAGE_MODEL=<id>  (current default: ${MODEL})\n`);
}

type Part = { text?: string; inlineData?: { mimeType?: string; data: string } };

async function callGemini(model: string, parts: Part[], generationConfig: Record<string, unknown>): Promise<Part[] | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}/models/${model}:generateContent?key=${requireKey()}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts }], generationConfig }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (err) {
      console.warn(`  ! network: ${err instanceof Error ? err.message : err}`);
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    if (res.status === 404) {
      console.error(`\nModel "${model}" not found for this key.\nRun:  npx tsx scripts/gen-exercise-art.ts --list-models\n`);
      process.exit(1);
    }
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) {
      console.warn(`  ! HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
      return null;
    }
    const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Part[] } }> };
    return data.candidates?.[0]?.content?.parts || null;
  }
  return null;
}

/** One image, base64 PNG, or null if the model returned no picture. */
async function generateOne(t: Target): Promise<string | null> {
  const ref = readFileSync(t.refFile).toString("base64");
  const text = t.sameFigure
    ? `${STYLE} The reference image shows a figure in one position of an exercise. Draw THE SAME figure — same drawing style, same size, same camera angle, same direction it faces, same equipment in the same place — in a different position of the same exercise: ${t.prompt}.`
    : `${STYLE} The reference image is ONLY a style guide (line weight, head, proportions): ignore its pose completely. The figure is ${t.prompt}.`;
  const parts = await callGemini(MODEL, [{ inlineData: { mimeType: "image/png", data: ref } }, { text }], {
    responseModalities: ["TEXT", "IMAGE"],
  });
  for (const part of parts || []) if (part.inlineData?.data) return part.inlineData.data;
  return null;
}

async function saveTrimmed(b64: string, file: string) {
  await sharp(Buffer.from(b64, "base64"))
    .flatten({ background: "#ffffff" })
    .trim({ background: "#ffffff", threshold: 12 })
    .resize(600, 600, { fit: "contain", background: "#ffffff" })
    .extend({ top: 20, bottom: 20, left: 20, right: 20, background: "#ffffff" })
    .png({ compressionLevel: 9 })
    .toFile(file);
}

async function pool<T>(items: T[], worker: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) await worker(items[next++]);
    })
  );
}

// --- Judging ---------------------------------------------------------------

interface Verdict {
  /** What the judge thought the picture shows, before being told. */
  sees: string;
  /** 0-10: how faithfully the picture matches the pose description. */
  score: number;
  issues: string;
}

type Verdicts = Record<string, Verdict>;
const VERDICTS_JSON = `${CAND_DIR}/verdicts.json`;

function loadVerdicts(): Verdicts {
  return existsSync(VERDICTS_JSON) ? JSON.parse(readFileSync(VERDICTS_JSON, "utf8")) : {};
}

async function judgeOne(file: string, t: Target): Promise<Verdict | null> {
  const img = readFileSync(file).toString("base64");
  const text =
    `You are checking an instructional exercise diagram for a workout app. Look ONLY at the picture first.\n` +
    `1. "sees": in one sentence, describe the body position exactly as drawn (which limbs are where, facing up or down, what touches the floor), and name the exercise you would guess it is.\n` +
    `2. The picture is SUPPOSED to show: "${t.label}" — ${t.prompt}\n` +
    `   "score" (integer 0-10): 10 = every stated detail is clearly and unambiguously drawn and anatomy is correct; 7 = right pose, one minor detail off; 4 = recognisable but a key detail is wrong or ambiguous; 0-3 = wrong pose, wrong orientation (e.g. face down instead of face up), tangled, merged, extra or missing limbs, or contains text/arrows.\n` +
    `   "issues": the concrete mismatches, or "" if none.\n` +
    `Be strict: an athlete must be able to copy this position without any text. Reply with JSON only: {"sees": string, "score": number, "issues": string}`;
  const parts = await callGemini(JUDGE_MODEL, [{ inlineData: { mimeType: "image/png", data: img } }, { text }], {
    responseMimeType: "application/json",
    temperature: 0,
  });
  const raw = (parts || []).map((p) => p.text || "").join("");
  try {
    const v = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "") as Verdict;
    return { sees: String(v.sees || ""), score: Math.max(0, Math.min(10, Number(v.score) || 0)), issues: String(v.issues || "") };
  } catch {
    return null;
  }
}

function candidateFiles(id: string): string[] {
  if (!existsSync(CAND_DIR)) return [];
  const re = new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)\\.png$`);
  return readdirSync(CAND_DIR)
    .filter((f) => re.test(f))
    .sort((a, b) => Number(a.match(re)![1]) - Number(b.match(re)![1]));
}

async function judge(targets: Target[]) {
  requireKey();
  const verdicts = loadVerdicts();
  const jobs: Array<{ file: string; t: Target }> = [];
  for (const t of targets) for (const f of candidateFiles(t.id)) if (!verdicts[f]) jobs.push({ file: f, t });
  console.log(`Judge: ${JUDGE_MODEL}\nScoring ${jobs.length} candidate(s)...\n`);
  let done = 0;
  await pool(jobs, async ({ file, t }) => {
    const v = await judgeOne(`${CAND_DIR}/${file}`, t);
    if (v) verdicts[file] = v;
    if (++done % 20 === 0) {
      console.log(`  ${done}/${jobs.length}`);
      writeFileSync(VERDICTS_JSON, JSON.stringify(verdicts, null, 1));
    }
  });
  writeFileSync(VERDICTS_JSON, JSON.stringify(verdicts, null, 1));
  for (const t of targets) {
    const scored = candidateFiles(t.id).map((f) => ({ f, v: verdicts[f] })).filter((x) => x.v);
    if (scored.length === 0) continue;
    scored.sort((a, b) => b.v.score - a.v.score);
    const best = scored[0];
    console.log(`${best.v.score >= 8 ? "ok  " : "WEAK"} ${t.id}: best ${best.f} (${best.v.score})${best.v.issues ? ` — ${best.v.issues.slice(0, 110)}` : ""}`);
  }
  contactSheet(targets.filter((t) => candidateFiles(t.id).length > 0));
}

// --- Review sheet ----------------------------------------------------------

function contactSheet(targets: Target[]) {
  const verdicts = loadVerdicts();
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const rows = targets
    .map((t) => {
      const imgs = candidateFiles(t.id)
        .map((f) => {
          const n = f.match(/-(\d+)\.png$/)![1];
          const v = verdicts[f];
          return `<figure><img src="./${f}" alt="${t.id} candidate ${n}"><figcaption>#${n}${v ? ` · <b>${v.score}/10</b><br>${esc(v.sees)}${v.issues ? `<br><i>${esc(v.issues)}</i>` : ""}` : ""}</figcaption></figure>`;
        })
        .join("");
      return `<section><h2>${esc(t.label)}</h2><p>${esc(t.prompt)}</p><div class="row">${imgs}</div>
<code>npx tsx scripts/gen-exercise-art.ts --promote ${t.id} &lt;n&gt;</code></section>`;
    })
    .join("\n");

  writeFileSync(
    `${CAND_DIR}/index.html`,
    `<!doctype html><meta charset="utf-8"><title>Exercise art candidates</title>
<style>
 body{font-family:system-ui,sans-serif;background:#faf6ea;color:#26301a;margin:0;padding:24px}
 h1{font-size:20px} h2{font-size:15px;margin:0 0 4px} p{font-size:12px;color:#5c6647;margin:0 0 8px;max-width:900px}
 section{background:#fff;border:2px solid #26301a;border-radius:14px;padding:14px;margin-bottom:18px}
 .row{display:flex;flex-wrap:wrap;gap:12px}
 figure{margin:0;width:190px}
 img{width:190px;height:190px;object-fit:contain;background:#fff;border:2px solid #d8d2bc;border-radius:10px;display:block}
 figcaption{font-size:11px;color:#5c6647;margin-top:4px}
 code{display:inline-block;margin-top:10px;font-size:12px;background:#f4efdd;padding:5px 8px;border-radius:6px}
</style>
<h1>Exercise art candidates</h1>
<p>Pick the clearest pose per exercise, then run the promote command under it. Scores come from <code>--judge</code>: the first line is what a vision model saw before it was told the exercise.</p>
${rows}`
  );
}

function promote(id: string, index: string) {
  const src = `${CAND_DIR}/${id}-${index}.png`;
  if (!existsSync(src)) {
    console.error(`No such candidate: ${src}`);
    process.exit(1);
  }
  if (!allTargets().some((t) => t.id === id)) {
    console.error(`"${id}" is not a picture id in the registry.`);
    process.exit(1);
  }
  mkdirSync(FINAL_DIR, { recursive: true });
  copyFileSync(src, `${FINAL_DIR}/${id}.png`);

  const ready: string[] = JSON.parse(readFileSync(READY_JSON, "utf8"));
  if (!ready.includes(id)) ready.push(id);
  ready.sort();
  writeFileSync(READY_JSON, `${JSON.stringify(ready, null, 2)}\n`);
  console.log(`Promoted ${id} #${index} -> ${FINAL_DIR}/${id}.png  (${ready.length}/${allTargets().length} done)`);
}

/** Registry, ready list and files on disk must agree — run in CI. */
function check(): boolean {
  const ids = new Set(allTargets().map((t) => t.id));
  const ready: string[] = JSON.parse(readFileSync(READY_JSON, "utf8"));
  const files = new Set(readdirSync(FINAL_DIR).filter((f) => f.endsWith(".png")).map((f) => f.replace(/\.png$/, "")));
  const problems: string[] = [];
  for (const id of ready) {
    if (!ids.has(id)) problems.push(`ready list has "${id}" but the registry does not`);
    if (!files.has(id)) problems.push(`ready list has "${id}" but ${FINAL_DIR}/${id}.png is missing`);
  }
  for (const f of files) if (!ready.includes(f)) problems.push(`${FINAL_DIR}/${f}.png exists but is not in the ready list`);
  // An exercise drawn as an animated figure needs no still.
  const primaryMissing = EXERCISE_ART.filter((e) => !ready.includes(e.slug) && !EXERCISE_FIGURES[e.slug] && !SAME_PICTURE[e.slug]).map((e) => e.slug);
  for (const p of problems) console.error(`✗ ${p}`);
  console.log(`${ready.length} pictures promoted, ${ids.size} in the registry${primaryMissing.length ? `; no primary yet: ${primaryMissing.join(", ")}` : ""}`);
  return problems.length === 0;
}

async function main() {
  const a = args();
  if (a.listModels) return listModels();
  if (a.check) return void (check() || process.exit(1));
  if (a.promote) return promote(a.promote[0], a.promote[1]);

  let targets = allTargets();
  if (a.only.length) {
    const unknown = a.only.filter((id) => !targets.some((t) => t.id === id));
    if (unknown.length) {
      console.error(`Unknown picture id(s): ${unknown.join(", ")}`);
      process.exit(1);
    }
    targets = targets.filter((t) => a.only.includes(t.id));
  }
  if (a.judge) return judge(targets);

  requireKey();
  mkdirSync(CAND_DIR, { recursive: true });
  const ready: string[] = JSON.parse(readFileSync(READY_JSON, "utf8"));
  // By default only draw what has neither a still nor an animated figure.
  if (!a.only.length && !a.force) targets = targets.filter((t) => !ready.includes(t.id) && !EXERCISE_FIGURES[t.id.split("--")[0]] && !SAME_PICTURE[t.id.split("--")[0]]);
  // A movement's second frame is drawn against its primary — which must exist first.
  const blocked = targets.filter((t) => !existsSync(t.refFile));
  for (const t of blocked) console.warn(`  skip ${t.id}: its reference ${t.refFile} is not promoted yet`);
  targets = targets.filter((t) => existsSync(t.refFile));

  if (targets.length === 0) {
    console.log("Nothing to generate (all promoted — use --force or --only <id>).");
    return;
  }

  console.log(`Model: ${MODEL}\nGenerating ${a.n} candidate(s) for ${targets.length} picture(s)...\n`);
  await pool(targets, async (t) => {
    // Number after the candidates already on disk, so a re-run adds rather than overwrites.
    const start = candidateFiles(t.id).length;
    let saved = 0;
    for (let i = 0; i < a.n; i++) {
      const b64 = await generateOne(t);
      if (!b64) continue;
      saved++;
      await saveTrimmed(b64, `${CAND_DIR}/${t.id}-${start + saved}.png`);
    }
    console.log(`  ${saved}/${a.n}  ${t.label}`);
  });

  contactSheet(targets);
  console.log(`\nNext:  npx tsx scripts/gen-exercise-art.ts --judge${a.only.length ? ` --only ${a.only.join(",")}` : ""}\nthen open ${CAND_DIR}/index.html to review and promote.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
