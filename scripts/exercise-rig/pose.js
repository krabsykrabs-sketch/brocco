/**
 * Poses in words a coach would use, turned into joints.
 *
 * The athlete faces -x, so the LEFT side is nearest a side-on camera. Coordinates for authors are
 * [forward, up, left]. Angles are in the plane you see from the side: for a limb 0 = hanging down,
 * 90 = pointing forward, 180 = up, -90 = back; for the trunk 0 = upright, 90 = face down (head
 * forward), -90 = lying on the back.
 *
 * key = { lean, chest?, upper?, head?,          trunk angles (each defaults to the one before)
 *         turn?, cturn?, tip?, ctip?, yaw?,     turn left about the spine / tip towards the left / turn the whole body
 *         aL, aR: [upper arm, forearm, out?, forearm out?]   or { to: [f,u,l], pole: [f,u,l] }
 *         lL, lR: [thigh, shin, foot?, out?, shin out?]      or { to, pole, foot?, tout? }
 *         on?, at?, root?, up? }                which joint is fixed and where; `up` = height above the floor
 */
const FW = (v) => [-v[0], v[1], v[2]], RAD = Math.PI / 180;
const limbDir = (a, o, s) => [-Math.sin(a * RAD) * Math.cos(o * RAD), -Math.cos(a * RAD) * Math.cos(o * RAD), s * Math.sin(o * RAD)];
const CLEAR = { kn: 0.056, el: 0.046, wr: 0.045 };

function build(k) {
  const trunk = (deg, turn = 0, tip = 0) => { const a = deg * RAD; let u = [-Math.sin(a), Math.cos(a), 0], f = [-Math.cos(a), -Math.sin(a), 0]; if (tip) u = V.rot(u, f, -tip); f = V.rot(f, u, turn); return { u, f }; };
  const yaw = (v) => (k.yaw ? V.rot(v, [0, 1, 0], k.yaw) : v), T = (o) => ({ u: yaw(o.u), f: yaw(o.f) });
  const lean = k.lean, chest = k.chest ?? lean, upper = k.upper ?? chest, head = k.head ?? upper;
  const pose = { pelvis: { pos: [0, 0, 0], ...T(trunk(lean, k.turn, k.tip)) }, chest: T(trunk(chest, k.cturn ?? k.turn, k.ctip ?? k.tip)), upper: T(trunk(upper, k.cturn ?? k.turn, k.utip ?? k.ctip ?? k.tip)), head: T(trunk(head, k.hturn ?? k.cturn ?? k.turn, k.htip ?? k.utip ?? k.ctip ?? k.tip)), prot: k.prot || 0, shoulderLift: k.shrug || 0, scap: k.scap };
  const dummy = { pos: [0, -1, 0], pole: [1, 0, 0] }; for (const s of ["L", "R"]) { pose["hand" + s] = { ...dummy }; pose["foot" + s] = { ...dummy, toe: [-1, 0, 0] }; }
  // `body: true` measures limb angles against the trunk instead of the room (for poses lying on the side).
  const base = (part) => { if (!k.body) return yaw; const { u, f } = part, l = V.cross(u, f); return (v) => V.at([0, 0, 0], [f, -v[0]], [u, v[1]], [l, v[2]]); };
  const place = () => {
    const J = solve(pose);
    for (const [s, n] of [["L", 1], ["R", -1]]) {
      const a = k["a" + s], l = k["l" + s], A = base(pose.chest), B = base(pose.pelvis);
      if (Array.isArray(a)) { const el = V.at(J["sh" + s], [A(limbDir(a[0], a[2] ?? 4, n)), L.upper]), d = A(limbDir(a[1], a[3] ?? a[2] ?? 2, n)); pose["hand" + s] = { elbow: el, pos: V.at(el, [d, L.fore]), dir: k["hd" + s] ? yaw(FW(k["hd" + s])) : d, n: k["hn" + s] && yaw(FW(k["hn" + s])) }; }
      const foot = (ang, o) => { const t = B(limbDir(ang, o, n)), up = B(limbDir(ang + 90, 0, n)); return { toe: t, up: V.norm(V.at(up, [t, -V.dot(up, t)])) }; };
      if (Array.isArray(l)) { const o = l[3] ?? 3, kn = V.at(J["hip" + s], [B(limbDir(l[0], o, n)), L.thigh]), an = V.at(kn, [B(limbDir(l[1], l[4] ?? 0, n)), L.shin]); pose["foot" + s] = { knee: kn, pos: an, ...foot(l[2] ?? 90, k["tout" + s] ?? k.tout ?? 6) }; }
      else pose["foot" + s] = { pos: FW(l.to[1] === null ? [l.to[0], flatAt(l.foot ?? 90), l.to[2]] : l.to), pole: yaw(FW(l.pole || [1, 0, 0.1 * n])), ...foot(l.foot ?? 90, l.tout ?? k.tout ?? 6) };
      if (!Array.isArray(a)) pose["hand" + s] = { pos: FW(a.to), pole: yaw(FW(a.pole || [-1, -0.4, 0.3 * n])), dir: a.dir && yaw(FW(a.dir)), n: a.n && yaw(FW(a.n)) };
    }
    return solve(pose);
  };
  const shift = (d) => { pose.pelvis.pos = V.add(pose.pelvis.pos, d); };
  let J = place();
  if (k.root) shift(V.sub(FW(k.root), J.P));
  else if (k.on) shift(V.sub(FW(k.at), J[k.on]));
  else shift([-J.P[0] - (k.x || 0), (k.up || 0) - lowest(J, k), 0]);
  J = place();
  // Nothing goes through the floor: a foot or hand that would is lifted, the knee or elbow giving way.
  for (const s of ["L", "R"]) {
    const c = soleClear(J, s); if (J["an" + s][1] < c - 0.002 && !k.noFloor) { const f = pose["foot" + s], bend = V.sub(J["kn" + s], V.mix(J["hip" + s], J["an" + s], 0.5)); delete f.knee; f.pos = [J["an" + s][0], c, J["an" + s][2]]; f.pole = V.len(bend) > 0.02 ? bend : [-1, 0, 0]; }
    const h = pose["hand" + s]; if (J["wr" + s][1] < CLEAR.wr - 0.002 && !k.noFloor) { const bend = V.sub(J["el" + s], V.mix(J["sh" + s], J["wr" + s], 0.5)); delete h.elbow; h.pos = [J["wr" + s][0], CLEAR.wr, J["wr" + s][2]]; h.pole = V.len(bend) > 0.02 ? bend : [1, 0, 0]; }
  }
  J = solve(pose);
  for (const s of ["L", "R"]) { // palms: flat on the floor when they touch it, otherwise facing in
    const h = pose["hand" + s], onFloor = J["wr" + s][1] < 0.07; let d = h.dir || V.norm(V.sub(J["wr" + s], J["el" + s]));
    if (onFloor && !h.dir) { d = [d[0], 0, d[2]]; if (V.len(d) < 0.35) d = [pose.upper.u[0], 0, pose.upper.u[2]]; if (V.len(d) < 0.2) d = [-1, 0, 0]; d = V.norm([V.norm(d)[0], -0.1, V.norm(d)[2]]); }
    h.dir = d; h.n = h.n || (onFloor || Math.abs(d[2]) > 0.75 ? [0, 1, 0] : [0, 0, 1]);
  }
  return pose;
}
/** Height the ankle needs so that the shoe, at its current angle, just touches the floor. */
function soleClear(J, s) { const t = J["td" + s], u = J["fu" + s]; return -Math.min(-0.073 * u[1] - 0.05 * t[1], -0.073 * u[1] + 0.15 * t[1], 0.02 * u[1] + 0.15 * t[1], 0.045 * u[1], -0.043); }
/** Ankle height of a foot standing on the floor at this angle (90 = flat, less = heel up). */
const flatAt = (deg) => { const t = -Math.cos(deg * RAD), u = Math.sin(deg * RAD); return -Math.min(-0.073 * u - 0.05 * t, -0.073 * u + 0.15 * t, 0.02 * u + 0.15 * t, 0.045 * u, -0.043); };
function lowest(J, k) {
  let y = Math.min(J.P[1] - 0.12, J.head[1] - 0.1, J.neck[1] - 0.085, J.rib[1] - 0.11);
  for (const s of ["L", "R"]) { y = Math.min(y, J["hip" + s][1] - 0.095); if (Array.isArray(k["l" + s])) y = Math.min(y, J["an" + s][1] - soleClear(J, s), J["kn" + s][1] - CLEAR.kn); if (Array.isArray(k["a" + s])) y = Math.min(y, J["wr" + s][1] - CLEAR.wr, J["el" + s][1] - CLEAR.el); }
  return y;
}
const NUM = ["lean", "chest", "upper", "head", "turn", "cturn", "hturn", "tip", "ctip", "utip", "htip", "yaw", "prot", "shrug", "scap", "tout", "toutL", "toutR", "up"];
const filled = (k) => { const o = { ...k }; o.chest ??= o.lean; o.upper ??= o.chest; o.head ??= o.upper; o.turn ??= 0; o.cturn ??= o.turn; o.hturn ??= o.cturn; o.tip ??= 0; o.ctip ??= o.tip; o.utip ??= o.ctip; o.htip ??= o.utip;
  if (o.rel) for (const a of ["aL", "aR"]) if (Array.isArray(o[a])) o[a] = [o[a][0] - o.upper, o[a][1] - o.upper, ...o[a].slice(2)]; // arms measured from the trunk
  return o; };
const mixNum = (a, b, t) => (a === undefined && b === undefined ? undefined : mix(a ?? 0, b ?? 0, t));
/** The pose between two keys. A limb that is fixed in either key moves by its end point, any other swings. */
function between(A, B, t, dip = 0) {
  const a = A.k, b = B.k, o = { ...a }; for (const n of NUM) o[n] = mixNum(a[n], b[n], t);
  for (const s of ["L", "R"]) for (const p of ["a", "l"]) {
    const x = a[p + s], y = b[p + s];
    if (Array.isArray(x) && Array.isArray(y)) { const d = p === "a" ? [0, 0, 4, 4] : [0, 0, 90, 3, 0]; const X = d.map((v, i) => x[i] ?? (p === "a" && i === 3 ? x[2] : undefined) ?? v), Y = d.map((v, i) => y[i] ?? (p === "a" && i === 3 ? y[2] : undefined) ?? v); o[p + s] = X.map((v, i) => mix(v, Y[i], t)); }
    else { const e = p === "a" ? "wr" : "an", m = p === "a" ? "el" : "kn", r = p === "a" ? "sh" : "hip", unW = (v) => [-v[0], v[1], v[2]];
      const pole = (K) => { const q = K.k[p + s]; if (q.pole) return V.norm(q.pole); return V.norm(unW(V.sub(K.J[m + s], V.mix(K.J[r + s], K.J[e + s], 0.5)))); };
      const to = V.mix(unW(A.J[e + s]), unW(B.J[e + s]), t); to[1] += (x.arc ?? y.arc ?? 0) * Math.sin(Math.PI * t);
      const foot = (q) => (Array.isArray(q) ? q[2] ?? 90 : q.foot ?? 90); const dir = (q) => (Array.isArray(q) ? undefined : q.dir);
      o[p + s] = { to, pole: V.mix(pole(A), pole(B), t), foot: mix(foot(x), foot(y), t), tout: mixNum(x.tout, y.tout, t), dir: dir(x) && dir(y) ? V.mix(dir(x), dir(y), t) : t < 0.5 ? dir(x) : dir(y), n: (t < 0.5 ? x : y).n }; } }
  for (const n of ["hdL", "hdR", "hnL", "hnR"]) if (a[n] && b[n]) o[n] = V.mix(a[n], b[n], t);
  if (a.on && a.on === b.on) o.at = V.mix(a.at, b.at, t);
  else { delete o.on; const P = (K) => [-K.J.P[0], K.J.P[1], K.J.P[2]]; o.root = V.mix(P(A), P(B), t); if (dip) o.root[1] += dip * Math.sin(Math.PI * t); }
  return o;
}
/**
 * An exercise from its keys. opts: mv / hd = seconds to move / to rest at a key (number or one per
 * step), cycle = a→b→c→a instead of there and back, peak = key where the working muscle glows most.
 */
function exercise(keys, opts = {}) {
  const E = { style: "app", mat: opts.mat, cam: opts.cam || {}, props: opts.props, fitProps: opts.fitProps, under: opts.under };
  keys = keys.map(filled); let K; const ready = () => K || (K = keys.map((k) => { const pose = build(k); return { k, pose, J: solve(pose) }; }));
  const n = keys.length, path = opts.path || (n < 2 ? [0] : opts.cycle ? [...keys.keys(), 0] : [...keys.keys(), ...[...keys.keys()].slice(0, -1).reverse()]), pick = (v, i, d) => (Array.isArray(v) ? v[i % v.length] : v ?? d);
  const steps = path.slice(0, -1).map((a, i) => { const b = path[i + 1]; return { a, b, mv: pick(opts.mv, i, 0.85), hd: keys[a].air ? 0 : pick(opts.hd, i, 0.4) }; }), total = steps.reduce((s, q) => s + q.mv + q.hd, 0);
  const peak = opts.peak ?? n - 1; E.hold = n < 2; E.seconds = total || 1; E.fps = opts.fps || (total && total < 1.6 ? 25 : 20);
  const locate = (t) => { if (n < 2) return { a: 0, b: 0, e: 0 }; let s = (((t % 1) + 1) % 1) * total; for (const q of steps) { if (s < q.hd + q.mv) { const x = clamp((s - q.hd) / q.mv); const up = keys[q.b].air && !keys[q.a].air, dn = keys[q.a].air && !keys[q.b].air; return { ...q, e: up ? 1 - (1 - x) ** 2 : dn ? x * x : opts.linear ? x : x * x * (3 - 2 * x) }; } s -= q.hd + q.mv; } return { a: path.at(-1), b: path.at(-1), e: 0 }; };
  E.frame = (t) => { ready(); const { a, b, e } = locate(t); return e <= 0 || a === b ? K[a].pose : e >= 1 ? K[b].pose : build(between(K[a], K[b], e, opts.dip)); };
  const at = opts.key ?? (n > 1 ? n - 1 : 0); let s = 0; E.key = 0; for (const q of steps) { if (q.a === at) { E.key = Math.min(0.999, (s + Math.min(q.hd, 0.02)) / total); break; } s += q.hd + q.mv; } if (n > 1 && keys[at].air) E.key = Math.min(0.999, s / total);
  E.sheet = []; { let q0 = 0; const seen = new Set(); for (const q of steps) { if (!seen.has(q.a)) { seen.add(q.a); E.sheet.push(Math.min(0.999, (q0 + q.hd * 0.5) / total)); } q0 += q.hd + q.mv; } }
  E.effort = (t) => { if (n < 2) return 1; const { a, b, e } = locate(t), g = (i) => (opts.alt ? 1 : i === peak ? 1 : 0); return mix(g(a), g(b), e); };
  if (opts.work) E.muscles = (t, J) => muscles(opts.work, J, 0.5 + 0.5 * E.effort(t));
  return E;
}

// ---- muscles ----------------------------------------------------------------
/** Where a muscle sits on the body: "glutes", or "glutes.L" for one side. */
function muscles(names, J, k) {
  const out = []; for (const word of names.split(" ")) { const [m, only] = word.split("."); for (const s of ["L", "R"]) { if (only && only !== s) continue; const d = s === "L" ? 1 : -1, hip = J["hip" + s], kn = J["kn" + s], an = J["an" + s], sh = J["sh" + s], el = J["el" + s], wr = J["wr" + s], { pe, ch } = J;
    const thigh = V.norm(V.sub(kn, hip)), shin = V.norm(V.sub(an, kn)); let fr = V.at(pe.f, [thigh, -V.dot(pe.f, thigh)]); fr = V.len(fr) > 0.35 ? V.norm(fr) : V.norm(V.at(pe.u, [thigh, -V.dot(pe.u, thigh)])); if (V.dot(thigh, pe.f) > 0.7) fr = V.norm(V.at(pe.u, [thigh, -V.dot(pe.u, thigh)]));
    const back = V.norm(V.at(J["td" + s], [shin, -V.dot(J["td" + s], shin)])).map((x) => -x), on = (a, b, t) => V.mix(a, b, t), q = (o, ...p) => V.at(o, ...p), rib = (x, y, z) => V.at(J.rib, [ch.l, d * x], [ch.u, y], [ch.f, z]), wa = (x, y, z) => V.at(J.waist, [ch.l, d * x], [ch.u, y], [ch.f, z]);
    const arm = V.norm(V.sub(el, sh)); let af = V.cross(ch.l, arm); af = V.len(af) > 0.3 ? V.norm(af) : ch.f; if (V.dot(af, V.sub(wr, el)) < 0) af = V.mul(af, -1);
    const T = { glutes: [q(J.P, [pe.l, d * 0.07], [pe.f, -0.13], [pe.u, -0.03]), q(hip, [pe.f, -0.09], [thigh, 0.03]), 0.085], glutemed: [q(hip, [pe.l, d * 0.075], [pe.f, -0.05], [pe.u, 0.0]), q(hip, [pe.l, d * 0.05], [pe.f, -0.09], [pe.u, 0.03]), 0.085],
      quads: [q(on(hip, kn, 0.35), [fr, 0.08]), q(on(hip, kn, 0.78), [fr, 0.065]), 0.075], hams: [q(on(hip, kn, 0.35), [fr, -0.085]), q(on(hip, kn, 0.8), [fr, -0.065]), 0.075], adductors: [q(on(hip, kn, 0.25), [pe.l, -d * 0.08]), q(on(hip, kn, 0.7), [pe.l, -d * 0.06]), 0.07],
      hipflexor: [q(hip, [pe.f, 0.09], [pe.u, 0.05]), q(hip, [pe.f, 0.09], [thigh, 0.07]), 0.075], calves: [q(on(kn, an, 0.2), [back, 0.06]), q(on(kn, an, 0.52), [back, 0.055]), 0.065], shins: [q(on(kn, an, 0.25), [back, -0.045]), q(on(kn, an, 0.75), [back, -0.035]), 0.05],
      abs: [wa(0.03, 0.09, 0.12), q(J.P, [pe.l, d * 0.03], [pe.f, 0.115], [pe.u, 0.07]), 0.075], obliques: [wa(0.125, 0.06, 0.03), q(J.P, [pe.l, d * 0.13], [pe.f, 0.04], [pe.u, 0.09]), 0.07], lowback: [wa(0.035, 0.04, -0.1), q(J.P, [pe.l, d * 0.035], [pe.f, -0.11], [pe.u, 0.09]), 0.06],
      spine: [wa(0.0, -0.03, -0.1), rib(0, 0.12, -0.11), 0.07], upperback: [rib(0.05, 0.1, -0.12), rib(0.05, 0.0, -0.12), 0.08], lats: [rib(0.13, 0.03, -0.05), rib(0.12, -0.1, -0.04), 0.085], chest: [rib(0.05, 0.06, 0.11), rib(0.1, 0.07, 0.09), 0.075], shoulders: [q(sh, [arm, -0.01]), q(sh, [arm, 0.06]), 0.075], sidebody: [rib(0.15, -0.05, 0), q(J.P, [pe.l, d * 0.14], [pe.u, 0.08]), 0.08],
      triceps: [q(on(sh, el, 0.35), [af, -0.05]), q(on(sh, el, 0.8), [af, -0.04]), 0.055], biceps: [q(on(sh, el, 0.35), [af, 0.05]), q(on(sh, el, 0.8), [af, 0.04]), 0.055], forearms: [on(el, wr, 0.15), on(el, wr, 0.6), 0.06], neck: [q(J.neck, [ch.f, -0.05]), q(J.neck, [ch.f, -0.05], [ch.u, 0.06]), 0.06] }[m];
    if (!T) throw new Error("no muscle " + m); out.push([T[0], T[1], T[2] * (0.75 + 0.25 * k), k]); } }
  return out;
}

// ---- props --------------------------------------------------------------------
const IRON = 9, BAND = 10, GEAR = 11, WALL = 15;
const capsule = (a, b, r, m = GEAR, g = 0, r2) => ({ a, b, r, r2, m, g }), slab = (c, h, m = GEAR) => ({ c: FW(c), h, m });
/** Box standing on the floor from f0 to f1 (forward), `top` high. */
const boxAt = (f0, f1, top, half = 0.3) => slab([(f0 + f1) / 2, top / 2, 0], [Math.abs(f1 - f0) / 2, top / 2, half]);
const wallAt = (f, half = 0.55, h = 1.95) => slab([f + 0.03, h / 2, 0], [0.03, h / 2, half], WALL);
const mid = (J, j) => V.mix(J[j + "L"], J[j + "R"], 0.5), fwd = (p) => -p[0], grip = (J, s) => V.at(J["wr" + s], [J["hd" + s], 0.075]);
const pole = (f, l = 0, h = 2) => capsule(FW([f, 0.03, l]), FW([f, h, l]), 0.022, GEAR, 1);
const dumbbell = (c, ax, g) => { const e = (x) => V.at(c, [ax, x]); return [capsule(e(-0.1), e(0.1), 0.014, IRON, g), capsule(e(-0.115), e(-0.085), 0.045, IRON, g), capsule(e(0.085), e(0.115), 0.045, IRON, g)]; };
/** Kettlebell gripped at c, its weight in direction d. */
const kettle = (c, d, ax = [0, 0, 1], g = 5) => { d = V.norm(d); const p = (s, x) => V.at(c, [ax, s], [d, x]); return [capsule(p(-0.038, 0), p(0.038, 0), 0.014, IRON, g), capsule(p(0.04, 0), p(0.06, 0.09), 0.014, IRON, g), capsule(p(-0.04, 0), p(-0.06, 0.09), 0.014, IRON, g), capsule(p(0, 0.165), p(0, 0.166), 0.085, IRON, g)]; };
const band = (...p) => p.slice(1).map((q, i) => capsule(p[i], q, 0.011, BAND, 8));
/** Two straps from one point up high to hands ("wr") or feet ("an"). */
const straps = (J, from, j = "wr") => ["L", "R"].flatMap((s) => { const e = j === "wr" ? grip(J, s) : J["an" + s]; return [capsule(FW(from), e, 0.009, IRON, 9), ...(j === "wr" ? [capsule(V.at(e, [[0, 0, 1], -0.06]), V.at(e, [[0, 0, 1], 0.06]), 0.017, BAND, 10)] : [])]; });
