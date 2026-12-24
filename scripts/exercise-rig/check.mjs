// node check.mjs — every frame of every exercise: nothing below the floor, no sudden jumps, planted feet and hands don't slide, no art missing.
import { createRequire } from "node:module"; import path from "node:path"; import fs from "node:fs";
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT, "x.js"))("playwright-core"), here = path.dirname(new URL(import.meta.url).pathname);
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ["--use-angle=gl"] }), p = await b.newPage(); p.on("pageerror", (e) => console.log("PAGE", e.message.slice(0, 600))); await p.goto("file://" + here + "/rig.html");
const { lines, slugs } = await p.evaluate(() => { const lines = [], slugs = Object.keys(EXERCISES);
  for (const s of slugs) { const E = EXERCISES[s], n = E.hold ? 1 : Math.round(E.seconds * E.fps), out = []; let prev, low = [0, ""], jump = [0, ""], slide = [0, ""]; const J0 = solve(E.frame(0));
    for (let i = 0; i <= n && !(E.hold && i); i++) { const J = solve(E.frame((i % n) / n)); if (E.props) { const q = E.props(J, J0, i / n); if (q.filter((x) => x.a).length > 28 || q.some((x) => [...(x.a || x.c)].some(Number.isNaN))) out.push("props"); }
      for (const j of ["wrL", "wrR", "elL", "elR", "knL", "knR", "anL", "anR", "head", "P"]) { if (J[j].some(Number.isNaN)) out.push("NaN " + j); const r = j === "head" ? 0.1 : j === "P" ? 0.1 : 0.043, d = r - J[j][1]; if (d > low[0]) low = [d, j + "@" + (i / n).toFixed(2)];
        if (prev) { const v = V.len(V.sub(J[j], prev[j])); if (v > jump[0]) jump = [v, j + "@" + (i / n).toFixed(2)]; if (/^(an|wr)/.test(j) && J[j][1] < 0.09 && prev[j][1] < 0.09 && v > slide[0]) slide = [v, j + "@" + (i / n).toFixed(2)]; } }
      prev = J; }
    if (low[0] > 0.02) out.push(`below floor ${low[0].toFixed(2)} ${low[1]}`); if (jump[0] > 0.2) out.push(`jump ${jump[0].toFixed(2)} ${jump[1]}`); if (slide[0] > 0.012) out.push(`slide ${slide[0].toFixed(3)} ${slide[1]}`); if (out.length) lines.push(s + ": " + [...new Set(out)].join(", ")); }
  return { lines, slugs }; });
console.log(lines.join("\n")); console.log(slugs.length, "exercises,", lines.length, "to look at"); if (process.argv[2]) fs.writeFileSync(process.argv[2], slugs.join("\n") + "\n"); await b.close();
