/**
 * Keys for an exercise from its old side-view pictogram (window.FIGURES, bundled from
 * src/lib/exercise-figures): the angles carry over, the proportions don't. Contacts with the
 * floor are put back by tilting the body until hands and feet both touch.
 */
function lift(slug, o = {}) {
  const D = FIGURES[slug], F = D.frames; let vote = 0; const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], ang = (v) => Math.atan2(v[0], v[1]) / RAD;
  for (const p of F) for (const l of [p.lN, p.lF]) if (l?.[2]) { const s = sub(l[0], l[1]), t = sub(l[2], l[1]); vote += -s[1] * t[0] + s[0] * t[1]; }
  const sg = (o.flip ?? vote < 0) ? -1 : 1, v2 = (a, b) => { const d = sub(a, b); return [d[0] * sg, d[1]]; };
  const raw = F.map((p) => {
    const lean = -(ang(v2(p.n, p.p)) - 180), norm = (a) => ((((a + 180) % 360) + 360) % 360) - 180, k = { lean: norm(lean) }, ho = norm(-(ang(v2(p.h, p.n)) - 180)); k.head = k.lean + clamp(norm(ho - k.lean), -70, 70) * 0.75;
    const limb = (root, l) => { const a = [ang(v2(l[0], root)), ang(v2(l[1], l[0]))]; if (l[2]) a.push(ang(v2(l[2], l[1]))); return a; };
    const same = (a, b) => a.slice(0, 2).every((x, i) => Math.abs(norm(x - b[i])) < 14);
    k.aL = p.aN && limb(p.n, p.aN); k.aR = p.aF && limb(p.n, p.aF); k.lL = p.lN && limb(p.p, p.lN); k.lR = p.lF && limb(p.p, p.lF);
    k.aL ??= k.aR; k.aR ??= k.aL; k.lL ??= k.lR; k.lR ??= k.lL; if (same(k.aL, k.aR)) k.aR = [...k.aL]; if (same(k.lL, k.lR)) k.lR = [...k.lL]; return k;
  });
  // turn the short way between keys
  const near = (a, b) => { while (b - a > 180) b -= 360; while (b - a < -180) b += 360; return b; };
  raw.forEach((k, i) => { if (!i) return; const q = raw[i - 1]; for (const n of ["lean", "head"]) k[n] = near(q[n], k[n]); for (const n of ["aL", "aR", "lL", "lR"]) k[n] = k[n].map((x, j) => near(q[n][j], x)); });
  const touch = (p) => { const c = {}; const y = (q, lim) => q && q[1] >= lim; for (const [s, a, l] of [["L", p.aN, p.lN], ["R", p.aF, p.lF]]) { if (y(a?.[1], 83.8)) c["wr" + s] = a[1]; if (y(a?.[0], 84)) c["el" + s] = a[0]; if (y(l?.[0], 83.8)) c["kn" + s] = l[0]; if (y(l?.[1], 84) || y(l?.[2], 85)) c["an" + s] = l[1]; } if (p.p[1] > 80.5) c.P = p.p; if (p.n[1] > 81) c.neck = p.n; return c; };
  const T = F.map(touch), gap = (J, j, k) => (j === "P" ? Math.min(J.P[1] - 0.12, J.hipL[1] - 0.095) : j === "neck" ? Math.min(J.neck[1] - 0.085, J.rib[1] - 0.11) : j.startsWith("an") ? J[j][1] - soleClear(J, j[2]) : J[j][1] - CLEAR[j.slice(0, 2)]);
  const keys = raw.map((k, i) => ({ ...k, ...(typeof o.each === "function" ? o.each(k, i) : {}), ...(o.keys?.[i] || {}) }));
  keys.forEach((k, i) => { // tilt until both ends touch
    const lo = Object.keys(T[i]).filter((j) => /^(an|kn|P)/.test(j)), hi = Object.keys(T[i]).filter((j) => /^(wr|el|neck)/.test(j)); if (!lo.length || !hi.length || o.noSettle) return;
    const turned = (d) => ({ ...k, lean: k.lean + d, chest: (k.chest ?? k.lean) + d, upper: (k.upper ?? k.chest ?? k.lean) + d, head: k.head + d, ...Object.fromEntries(["aL", "aR"].map((n) => [n, Array.isArray(k[n]) ? [k[n][0] - d, k[n][1] - d, ...k[n].slice(2)] : k[n]])), ...Object.fromEntries(["lL", "lR"].map((n) => [n, Array.isArray(k[n]) ? [k[n][0] - d, T[i]["kn" + n[1]] && T[i]["an" + n[1]] ? k[n][1] : k[n][1] - d, ...k[n].slice(2)] : k[n]])) });
    const err = (d) => { const J = solve(build({ ...turned(d), noFloor: true })), m = (g) => Math.min(...g.map((j) => gap(J, j, k))); return m(hi) - m(lo); };
    let d = 0; for (let n = 0; n < 12; n++) { const e = err(d), g = (err(d + 0.5) - e) / 0.5; if (Math.abs(g) < 1e-5) break; d -= clamp(e / g, -6, 6); } if (Math.abs(d) < 30) Object.assign(k, turned(d)); else console.warn("settle", slug, i, d.toFixed(0));
  });
  // Fix what stays put; everything else follows the old figure's travel.
  const J = keys.map((k) => solve(build(k))), un = (p) => [-p[0], p[1], p[2]], held = (j, a, b) => T[a][j] && T[b][j] && Math.hypot(T[a][j][0] - T[b][j][0], T[a][j][1] - T[b][j][1]) < 7, all = (j) => F.every((_, i) => held(j, 0, i));
  if (F.length > 1) {
    const anchor = o.on || ["anL", "anR", "knL", "knR", "P", "neck", "wrL"].find(all);
    if (anchor) { const at = un(J[0][anchor]); keys.forEach((k) => { k.on = anchor; k.at = at; }); }
    else keys.forEach((k, i) => { const p = un(J[i].P); k.root = [(F[i].p[0] - F[0].p[0]) * sg * 0.0213, p[1] + (T[i].anL || T[i].anR || T[i].P || T[i].wrL ? 0 : Math.max(0, 86 - Math.max(...[F[i].lN, F[i].lF].map((l) => l[1][1]))) * 0.0213), 0]; });
    const J2 = keys.map((k) => solve(build(k)));
    for (const [e, p] of [["wr", "a"], ["an", "l"]]) for (const s of ["L", "R"]) { const j = e + s; if (j === anchor || !all(j) || !all(e === "an" ? j : j) || (e === "an" && all("kn" + s))) continue; const to = un(J2[0][j]); if (e === "wr") to[1] = CLEAR.wr;
      keys.forEach((k, i) => { const m = V.sub(J2[i][(e === "wr" ? "el" : "kn") + s], V.mix(J2[i][(e === "wr" ? "sh" : "hip") + s], J2[i][j], 0.5)); k[p + s] = { to, pole: V.len(m) > 0.015 ? un(V.norm(m)) : e === "wr" ? [-1, 0, 0] : [1, 0, 0], foot: k[p + s][2] }; }); }
  }
  return keys;
}
