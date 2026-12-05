/**
 * Exercise figures: a jointed pictogram drawn from coordinates.
 *
 * The first diagram library was AI-generated line art — one still picture per
 * exercise. Two things were wrong with that and neither could be fixed by
 * drawing more of it: a still cannot show a MOVEMENT (plank up-downs, push-up
 * plus and scapular push-ups were all "a high plank"), and a generated
 * drawing is right or wrong by luck (the hip thrust lay face down on its
 * bench). So a figure here is data: where each joint is at the start of the
 * movement and where it is at the end. The player animates between the two,
 * which is the thing a still can't do, and a wrong pose is a number to change
 * rather than a picture to re-roll.
 *
 * Coordinates live on a 100×100 canvas, y down, floor at y = 90 unless the
 * figure says otherwise (a top-down view has no floor). Draw the athlete
 * facing RIGHT / leading with the LEFT side; "(right)" variants are mirrored
 * by the renderer.
 *
 * This module is pure (no React, no DOM) so the same code draws the player's
 * SVG and the review contact sheets in scripts/render-figures.ts.
 */

export type Pt = [number, number];

/**
 * One body position.
 *  - `n` neck / shoulder centre, `p` pelvis, `h` head centre.
 *  - arms are [elbow, wrist] from the shoulder; legs are [knee, ankle, toe?]
 *    from the hip. `N` is the limb NEAR the viewer (drawn on top), `F` the far one.
 *  - a side view needs nothing else: both shoulders sit at `n`, both hips at `p`.
 *    A front, back or top view sets the shoulder points `sN`/`sF` and hip
 *    points `pN`/`pF` apart, and the torso is drawn as the shape between them.
 *  - `z` overrides the back-to-front paint order when a limb must cross in
 *    front of (or behind) something it normally wouldn't.
 */
export interface Pose {
  h: Pt;
  n: Pt;
  p: Pt;
  sN?: Pt;
  sF?: Pt;
  pN?: Pt;
  pF?: Pt;
  aN?: [Pt, Pt];
  aF?: [Pt, Pt];
  lN?: [Pt, Pt] | [Pt, Pt, Pt];
  lF?: [Pt, Pt] | [Pt, Pt, Pt];
  z?: PartKey[];
  /**
   * Which way the kettlebell sits from the hand, in degrees (0 = right,
   * 90 = down). Left out, it carries on along the forearm — a swing. Set it
   * where gravity or a rack position says otherwise: in every frame or none.
   */
  bell?: number;
}

export type PartKey = "aF" | "lF" | "torso" | "lN" | "aN" | "head";

/** Equipment and surroundings, drawn behind the figure unless `front`. */
export type Prop =
  | { t: "box"; x: number; y: number; w: number; h: number; front?: boolean }
  | { t: "line"; a: Pt; b: Pt; w?: number; front?: boolean }
  | { t: "circle"; c: Pt; r: number; front?: boolean };

/**
 * Where a band or strap is tied: a fixed point, or a joint that moves with the
 * figure — wrist, ankle (`c`), toe, knee, neck or pelvis.
 */
export type Anchor = Pt | "wN" | "wF" | "cN" | "cF" | "tN" | "tF" | "kN" | "kF" | "n" | "p";

export interface FigureDef {
  /** 1 frame = a hold; 2-3 = a movement, in the order it happens. */
  frames: Pose[];
  props?: Prop[];
  /** Floor line y; `null` for a view from above. Default 90. */
  floor?: number | null;
  /** Dumbbells drawn at the wrists. */
  weights?: "both" | "N" | "F";
  /** An elastic band drawn taut from anchor to anchor (two, or more to run it under the feet). */
  band?: Anchor[];
  /** A suspension trainer: a strap from the fixed point up high to each hand or foot, with a handle there. */
  straps?: { from: Pt; to: Anchor[] };
  /**
   * A kettlebell: in one hand ("N" / "F"), one in each ("pair"), or a single
   * bell held by both hands ("two"). See `Pose.bell` for which way it sits.
   */
  kettlebell?: "N" | "F" | "pair" | "two";
  /**
   * How a movement repeats: "pingpong" (down and back up — the default) or
   * "cycle" (a → b → c → a, for alternating drills).
   */
  loop?: "pingpong" | "cycle";
  /** Which frame stands for the exercise in a still thumbnail. Default: the last. */
  key?: number;
}

export const FLOOR_Y = 90;

// --- Geometry ----------------------------------------------------------------

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpPt = (a: Pt, b: Pt, t: number): Pt => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/** Segment swings through an angle and keeps its length — how a free limb moves. */
function swing(prevA: Pt, a: Pt, prevB: Pt, b: Pt, prev: Pt, t: number): Pt {
  const va: Pt = [a[0] - prevA[0], a[1] - prevA[1]];
  const vb: Pt = [b[0] - prevB[0], b[1] - prevB[1]];
  const la = Math.hypot(va[0], va[1]);
  const lb = Math.hypot(vb[0], vb[1]);
  if (la < 0.01 || lb < 0.01) return [prev[0] + lerp(va[0], vb[0], t), prev[1] + lerp(va[1], vb[1], t)];
  const aa = Math.atan2(va[1], va[0]);
  let d = Math.atan2(vb[1], vb[0]) - aa;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const ang = aa + d * t;
  const len = lerp(la, lb, t);
  return [prev[0] + Math.cos(ang) * len, prev[1] + Math.sin(ang) * len];
}

/** A hand or foot that moves less than this between two frames is planted. */
const PLANTED = 7;

/**
 * Interpolate a limb the way a limb moves.
 *
 * A free limb swings: each segment keeps its length and turns through an
 * angle (blending end points in a straight line would shorten the leg halfway
 * through a leg swing). A PLANTED limb — the feet in a squat, the hands in a
 * push-up — must not slide, so its end point is held and the middle joint
 * (knee, elbow) is solved to fit, bending the way it bends in the key frames.
 */
function lerpChain(rootA: Pt, a: Pt[], rootB: Pt, b: Pt[], root: Pt, t: number): Pt[] {
  const planted = a.length >= 2 && b.length >= 2 && Math.hypot(a[1][0] - b[1][0], a[1][1] - b[1][1]) < PLANTED;
  if (!planted) {
    const out: Pt[] = [];
    let prevA = rootA, prevB = rootB, prev = root;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const pt = swing(prevA, a[i], prevB, b[i], prev, t);
      out.push(pt);
      prevA = a[i]; prevB = b[i]; prev = pt;
    }
    return out;
  }
  const end = lerpPt(a[1], b[1], t);
  const dist = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const l1 = lerp(dist(rootA, a[0]), dist(rootB, b[0]), t);
  const l2 = lerp(dist(a[0], a[1]), dist(b[0], b[1]), t);
  // Which side the joint bends to: the sign of (joint - root) × (end - root), from whichever frame is clearly bent.
  const cross = (r: Pt, j: Pt, e: Pt) => (j[0] - r[0]) * (e[1] - r[1]) - (j[1] - r[1]) * (e[0] - r[0]);
  const ca = cross(rootA, a[0], a[1]);
  const cb = cross(rootB, b[0], b[1]);
  const side = (Math.abs(ca) >= Math.abs(cb) ? ca : cb) >= 0 ? 1 : -1;
  const dx = end[0] - root[0], dy = end[1] - root[1];
  const d = Math.max(0.01, Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01));
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const ux = dx / Math.hypot(dx, dy || 0.0001), uy = dy / Math.hypot(dx, dy || 0.0001);
  // Perpendicular chosen so that cross(root, joint, end) has the sign of `side`.
  const joint: Pt = [root[0] + ux * along + side * uy * off, root[1] + uy * along - side * ux * off];
  const out: Pt[] = [joint, end];
  // The foot keeps its (blended) offset from the ankle.
  if (a[2] && b[2]) out.push([end[0] + lerp(a[2][0] - a[1][0], b[2][0] - b[1][0], t), end[1] + lerp(a[2][1] - a[1][1], b[2][1] - b[1][1], t)]);
  return out;
}

/** The pose `t` (0-1) of the way from `a` to `b`. */
export function blendPose(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const pick = (k: "sN" | "sF" | "pN" | "pF", fallback: "n" | "p") => lerpPt(a[k] ?? a[fallback], b[k] ?? b[fallback], t);
  const out: Pose = { h: lerpPt(a.h, b.h, t), n: lerpPt(a.n, b.n, t), p: lerpPt(a.p, b.p, t) };
  const wide = (k: "sN" | "sF" | "pN" | "pF") => a[k] != null || b[k] != null;
  if (wide("sN")) out.sN = pick("sN", "n");
  if (wide("sF")) out.sF = pick("sF", "n");
  if (wide("pN")) out.pN = pick("pN", "p");
  if (wide("pF")) out.pF = pick("pF", "p");
  const limb = (k: "aN" | "aF" | "lN" | "lF", rk: "sN" | "sF" | "pN" | "pF", fallback: "n" | "p") => {
    const la = a[k];
    const lb = b[k];
    if (!la || !lb) return la ?? lb;
    return lerpChain(a[rk] ?? a[fallback], la, b[rk] ?? b[fallback], lb, out[rk] ?? out[fallback], t);
  };
  const aN = limb("aN", "sN", "n");
  const aF = limb("aF", "sF", "n");
  const lN = limb("lN", "pN", "p");
  const lF = limb("lF", "pF", "p");
  if (aN) out.aN = aN as [Pt, Pt];
  if (aF) out.aF = aF as [Pt, Pt];
  if (lN) out.lN = lN as [Pt, Pt, Pt];
  if (lF) out.lF = lF as [Pt, Pt, Pt];
  if (a.bell != null && b.bell != null) {
    // Turn the short way round.
    const d = ((((b.bell - a.bell) % 360) + 540) % 360) - 180;
    out.bell = a.bell + d * t;
  }
  // Paint order can't blend — switch halfway.
  const z = t < 0.5 ? a.z : b.z;
  if (z) out.z = z;
  return out;
}

// --- Timeline ------------------------------------------------------------------

/** Seconds a movement rests at each key position, and takes to travel between two. */
const HOLD_SEC = 0.55;
const MOVE_SEC = 0.75;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/** The frame order of one full repetition, ending where it began. */
function repPath(def: FigureDef): number[] {
  const n = def.frames.length;
  if (n <= 1) return [0];
  const fwd = Array.from({ length: n }, (_, i) => i);
  if (def.loop === "cycle") return [...fwd, 0];
  return [...fwd, ...fwd.slice(0, -1).reverse()];
}

/** How long one repetition of the animation lasts, in seconds (0 for a hold). */
export function repSeconds(def: FigureDef): number {
  const steps = repPath(def).length - 1;
  return steps <= 0 ? 0 : steps * (HOLD_SEC + MOVE_SEC);
}

/** The pose at `sec` seconds into the looping animation. */
export function poseAt(def: FigureDef, sec: number): Pose {
  const path = repPath(def);
  if (path.length === 1) return def.frames[0];
  const step = HOLD_SEC + MOVE_SEC;
  const total = (path.length - 1) * step;
  const local = ((sec % total) + total) % total;
  const i = Math.min(path.length - 2, Math.floor(local / step));
  const within = local - i * step;
  const t = within <= HOLD_SEC ? 0 : ease((within - HOLD_SEC) / MOVE_SEC);
  return blendPose(def.frames[path[i]], def.frames[path[i + 1]], t);
}

/** The still that stands for the exercise (thumbnails, reduced motion). */
export function keyPose(def: FigureDef): Pose {
  return def.frames[Math.min(def.frames.length - 1, def.key ?? def.frames.length - 1)];
}

// --- Drawing -------------------------------------------------------------------

/** A drawable primitive; colours are roles so the renderer can theme them. */
export type Shape =
  | { k: "line"; a: Pt; b: Pt; w: number; c: Ink }
  | { k: "circle"; c0: Pt; r: number; fill: Ink | "none"; stroke: Ink; sw: number }
  | { k: "rect"; x: number; y: number; w: number; h: number; fill: Ink | "none"; stroke: Ink; sw: number }
  | { k: "poly"; pts: Pt[]; fill: Ink; stroke: Ink; sw: number };

/** ink = outline, body = near-side fill, far = far-side fill (a shade darker, for depth), gear = equipment. */
export type Ink = "ink" | "body" | "far" | "gear";

const OUTLINE = 1.5;
const WIDTH = { torso: 9.5, thigh: 7, shin: 5.6, foot: 4.6, upper: 5, fore: 4.4 };
const HEAD_R = 6.6;

function limbShapes(pts: Pt[], widths: number[], fill: Ink): Shape[] {
  const out: Shape[] = [];
  for (let i = 0; i < pts.length - 1; i++) out.push({ k: "line", a: pts[i], b: pts[i + 1], w: widths[i] + 2 * OUTLINE, c: "ink" });
  for (let i = 0; i < pts.length - 1; i++) out.push({ k: "line", a: pts[i], b: pts[i + 1], w: widths[i], c: fill });
  return out;
}

function anchorPt(pose: Pose, a: Anchor): Pt | null {
  if (typeof a !== "string") return a;
  if (a === "n" || a === "p") return pose[a];
  const limb = a[0] === "w" ? (a[1] === "N" ? pose.aN : pose.aF) : a[1] === "N" ? pose.lN : pose.lF;
  if (!limb) return null;
  if (a[0] === "w") return limb[1];
  if (a[0] === "k") return limb[0];
  if (a[0] === "c") return limb[1];
  return limb[2] ?? limb[1];
}

const BELL_R = 4.4;
/** Distance from the grip to the middle of the bell. */
const BELL_DROP = 6;

/** Every kettlebell in a pose: where it is gripped and where its weight sits. */
function bells(def: FigureDef, pose: Pose): { grip: Pt; at: Pt }[] {
  const kind = def.kettlebell;
  if (!kind) return [];
  const one = (elbow: Pt, grip: Pt) => {
    const deg = pose.bell ?? (Math.atan2(grip[1] - elbow[1], grip[0] - elbow[0]) * 180) / Math.PI;
    const rad = (deg * Math.PI) / 180;
    return { grip, at: [grip[0] + Math.cos(rad) * BELL_DROP, grip[1] + Math.sin(rad) * BELL_DROP] as Pt };
  };
  const { aN, aF } = pose;
  if (kind === "two") return aN && aF ? [one(lerpPt(aN[0], aF[0], 0.5), lerpPt(aN[1], aF[1], 0.5))] : [];
  return [kind !== "F" ? aN : undefined, kind !== "N" ? aF : undefined].flatMap((arm) => (arm ? [one(arm[0], arm[1])] : []));
}

function propShape(p: Prop): Shape {
  if (p.t === "box") return { k: "rect", x: p.x, y: p.y, w: p.w, h: p.h, fill: "gear", stroke: "ink", sw: 1.2 };
  if (p.t === "circle") return { k: "circle", c0: p.c, r: p.r, fill: "gear", stroke: "ink", sw: 1.2 };
  return { k: "line", a: p.a, b: p.b, w: p.w ?? 1.6, c: "ink" };
}

/** Everything to paint for one pose, back to front. */
export function figureShapes(def: FigureDef, pose: Pose): Shape[] {
  const out: Shape[] = [];
  const floor = def.floor === undefined ? FLOOR_Y : def.floor;
  if (floor != null) out.push({ k: "line", a: [-50, floor], b: [150, floor], w: 0.9, c: "ink" });
  for (const p of def.props || []) if (!p.front) out.push(propShape(p));

  // Straps hang behind the athlete, so a strap never crosses out a face.
  const handles: Pt[] = [];
  if (def.straps) {
    for (const to of def.straps.to) {
      const end = anchorPt(pose, to);
      if (!end) continue;
      out.push({ k: "line", a: def.straps.from, b: end, w: 1.1, c: "ink" });
      handles.push(end);
    }
    out.push({ k: "circle", c0: def.straps.from, r: 1.8, fill: "gear", stroke: "ink", sw: 1.2 });
  }

  const sN = pose.sN ?? pose.n;
  const sF = pose.sF ?? pose.n;
  const pN = pose.pN ?? pose.p;
  const pF = pose.pF ?? pose.p;
  const wide = pose.sN != null || pose.pN != null;

  const parts: Record<PartKey, Shape[]> = {
    aF: pose.aF ? limbShapes([sF, ...pose.aF], [WIDTH.upper, WIDTH.fore], "far") : [],
    lF: pose.lF ? limbShapes([pF, ...pose.lF], [WIDTH.thigh, WIDTH.shin, WIDTH.foot], "far") : [],
    torso: wide
      ? [
          { k: "poly", pts: [sN, sF, pF, pN], fill: "ink", stroke: "ink", sw: WIDTH.torso * 0.72 + 2 * OUTLINE },
          { k: "poly", pts: [sN, sF, pF, pN], fill: "body", stroke: "body", sw: WIDTH.torso * 0.72 },
        ]
      : limbShapes([pose.n, pose.p], [WIDTH.torso], "body"),
    lN: pose.lN ? limbShapes([pN, ...pose.lN], [WIDTH.thigh, WIDTH.shin, WIDTH.foot], "body") : [],
    aN: pose.aN ? limbShapes([sN, ...pose.aN], [WIDTH.upper, WIDTH.fore], "body") : [],
    head: [{ k: "circle", c0: pose.h, r: HEAD_R, fill: "body", stroke: "ink", sw: OUTLINE }],
  };
  for (const key of pose.z ?? (["aF", "lF", "torso", "lN", "aN", "head"] as PartKey[])) out.push(...parts[key]);

  for (const c0 of handles) out.push({ k: "circle", c0, r: 2.2, fill: "gear", stroke: "ink", sw: 1.3 });
  if (def.band) {
    const pts = def.band.map((a) => anchorPt(pose, a));
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (a && b) out.push({ k: "line", a, b, w: 1.5, c: "ink" });
    }
  }
  for (const { grip, at } of bells(def, pose)) {
    // The handle is a loop from the grip to the bell; the bell is solid iron.
    out.push({ k: "circle", c0: lerpPt(grip, at, 0.3), r: 2.8, fill: "none", stroke: "ink", sw: 1.5 });
    out.push({ k: "circle", c0: at, r: BELL_R, fill: "ink", stroke: "body", sw: 0.7 });
  }
  if (def.weights) {
    for (const arm of [def.weights !== "F" ? pose.aN : undefined, def.weights !== "N" ? pose.aF : undefined]) {
      if (!arm) continue;
      const [x, y] = arm[1];
      out.push({ k: "line", a: [x - 3.4, y], b: [x + 3.4, y], w: 2.2 + 2 * 0.9, c: "ink" });
      out.push({ k: "circle", c0: [x - 3.6, y], r: 2.3, fill: "ink", stroke: "ink", sw: 0 });
      out.push({ k: "circle", c0: [x + 3.6, y], r: 2.3, fill: "ink", stroke: "ink", sw: 0 });
    }
  }
  for (const p of def.props || []) if (p.front) out.push(propShape(p));
  return out;
}

/** Default palette for a standalone SVG (review sheets); the app themes these with its tokens. */
export const FIGURE_COLOURS: Record<Ink, string> = { ink: "#26301a", body: "#fffdf5", far: "#e6e0cb", gear: "#f4efdd" };

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A shape as an SVG element string. */
export function shapeToSvg(s: Shape, colours: Record<Ink, string> = FIGURE_COLOURS): string {
  const col = (c: Ink | "none") => (c === "none" ? "none" : colours[c]);
  switch (s.k) {
    case "line":
      return `<line x1="${r1(s.a[0])}" y1="${r1(s.a[1])}" x2="${r1(s.b[0])}" y2="${r1(s.b[1])}" stroke="${col(s.c)}" stroke-width="${r1(s.w)}" stroke-linecap="round"/>`;
    case "circle":
      return `<circle cx="${r1(s.c0[0])}" cy="${r1(s.c0[1])}" r="${r1(s.r)}" fill="${col(s.fill)}" stroke="${col(s.stroke)}" stroke-width="${s.sw}"/>`;
    case "rect":
      return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="1.2" fill="${col(s.fill)}" stroke="${col(s.stroke)}" stroke-width="${s.sw}"/>`;
    case "poly":
      return `<polygon points="${s.pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(" ")}" fill="${col(s.fill)}" stroke="${col(s.stroke)}" stroke-width="${r1(s.sw)}" stroke-linejoin="round"/>`;
  }
}

/**
 * The region of the canvas the figure actually uses across all of its
 * frames, padded — so a small pose (a plank is 15 units tall) fills the
 * picture instead of sitting in the middle of an empty square.
 */
export function figureViewBox(def: FigureDef): [number, number, number, number] {
  let x0 = 100, y0 = 100, x1 = 0, y1 = 0;
  const add = (x: number, y: number, pad: number) => {
    x0 = Math.min(x0, x - pad); x1 = Math.max(x1, x + pad);
    y0 = Math.min(y0, y - pad); y1 = Math.max(y1, y + pad);
  };
  for (const p of def.frames) {
    add(p.h[0], p.h[1], HEAD_R + OUTLINE);
    for (const q of [p.n, p.p, p.sN, p.sF, p.pN, p.pF, ...(p.aN ?? []), ...(p.aF ?? []), ...(p.lN ?? []), ...(p.lF ?? [])]) if (q) add(q[0], q[1], WIDTH.torso / 2 + OUTLINE);
  }
  for (const pr of def.props || []) {
    if (pr.t === "box") { add(pr.x, pr.y, 1); add(pr.x + pr.w, pr.y + pr.h, 1); }
    else if (pr.t === "circle") add(pr.c[0], pr.c[1], pr.r + 1);
    else { add(pr.a[0], pr.a[1], 1); add(pr.b[0], pr.b[1], 1); }
  }
  for (const anchor of def.band || []) if (typeof anchor !== "string") add(anchor[0], anchor[1], 1);
  if (def.straps) add(def.straps.from[0], def.straps.from[1], 2.5);
  for (const p of def.frames) for (const b of bells(def, p)) add(b.at[0], b.at[1], BELL_R + 0.5);
  const floor = def.floor === undefined ? FLOOR_Y : def.floor;
  if (floor != null) y1 = Math.max(y1, floor + 1.5);
  const PAD = 4;
  // Fit the content, but never more extreme than 2:1 either way — a plank is
  // wide and a pull-up is tall, and each should fill the space it is given.
  let w = x1 - x0 + 2 * PAD;
  let h = y1 - y0 + 2 * PAD;
  w = Math.min(100, Math.max(w, h / 2));
  h = Math.min(100, Math.max(h, w / 2));
  const cx = (x0 + x1) / 2;
  const x = Math.max(0, Math.min(100 - w, cx - w / 2));
  // Sit the figure on the bottom edge (the floor) rather than centring it vertically.
  const y = Math.max(0, Math.min(100 - h, y1 + PAD - h));
  return [r1(x), r1(y), r1(w), r1(h)];
}

/** A complete standalone SVG of one pose — used by the review script and tests. */
export function figureSvg(def: FigureDef, pose: Pose, opts: { size?: number; mirror?: boolean; background?: string } = {}): string {
  const size = opts.size ?? 640;
  const inner = figureShapes(def, pose).map((s) => shapeToSvg(s)).join("");
  const [vx, vy, vw, vh] = figureViewBox(def);
  const body = opts.mirror ? `<g transform="translate(${2 * vx + vw} 0) scale(-1 1)">${inner}</g>` : inner;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${size}" height="${Math.round((size * vh) / vw)}">${opts.background ? `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${opts.background}"/>` : ""}${body}</svg>`;
}

// --- Checks --------------------------------------------------------------------

/**
 * Structural problems with a figure, for the fixture test. Catches the
 * mistakes coordinates invite: a limb in one frame and not the next (it would
 * pop in mid-animation), a joint off the canvas, a limb that changes length
 * between frames (a leg can't stretch), a foot below the floor.
 */
export function figureProblems(def: FigureDef): string[] {
  const out: string[] = [];
  if (def.frames.length < 1 || def.frames.length > 3) out.push(`needs 1-3 frames, has ${def.frames.length}`);
  const floor = def.floor === undefined ? FLOOR_Y : def.floor;
  const limbKeys = ["aN", "aF", "lN", "lF"] as const;
  const root = (p: Pose, k: (typeof limbKeys)[number]): Pt =>
    k === "aN" ? p.sN ?? p.n : k === "aF" ? p.sF ?? p.n : k === "lN" ? p.pN ?? p.p : p.pF ?? p.p;
  const lengths = (p: Pose, k: (typeof limbKeys)[number]): number[] => {
    const pts = [root(p, k), ...(p[k] as Pt[])];
    return pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
  };
  def.frames.forEach((p, fi) => {
    const pts: Pt[] = [p.h, p.n, p.p, ...(p.aN ?? []), ...(p.aF ?? []), ...(p.lN ?? []), ...(p.lF ?? [])];
    for (const [x, y] of pts) {
      if (x < 2 || x > 98 || y < 2 || y > 98) out.push(`frame ${fi + 1}: a joint is off the canvas at ${x},${y}`);
      if (floor != null && y > floor + 0.5) out.push(`frame ${fi + 1}: a joint is below the floor at ${x},${y}`);
    }
    const headGap = Math.hypot(p.h[0] - p.n[0], p.h[1] - p.n[1]);
    if (headGap < 5 || headGap > 13) out.push(`frame ${fi + 1}: head is ${headGap.toFixed(1)} from the neck (expect 7-11)`);
  });
  if (floor != null) {
    for (const p of def.frames) for (const b of bells(def, p)) if (b.at[1] + BELL_R > floor + 1) out.push(`a kettlebell is below the floor at y ${b.at[1].toFixed(0)}`);
  }
  const first = def.frames[0];
  for (const p of def.frames.slice(1)) {
    for (const k of limbKeys) {
      if (!!p[k] !== !!first[k]) { out.push(`limb ${k} is not present in every frame`); continue; }
      if (!p[k] || !first[k]) continue;
      if (p[k]!.length !== first[k]!.length) { out.push(`limb ${k} has a different number of joints between frames`); continue; }
      const a = lengths(first, k);
      const b = lengths(p, k);
      a.forEach((len, i) => {
        // Front and top views foreshorten, so only flag a segment that more than halves or doubles.
        if (len > 4 && b[i] > 4 && (b[i] / len > 1.6 || b[i] / len < 0.6)) out.push(`limb ${k} segment ${i + 1} changes length ${len.toFixed(0)} → ${b[i].toFixed(0)} between frames`);
      });
    }
    if ((p.bell != null) !== (first.bell != null)) out.push("bell must be set in every frame or none");
    for (const k of ["sN", "sF", "pN", "pF"] as const) if ((p[k] != null) !== (first[k] != null)) out.push(`${k} must be set in every frame or none`);
  }
  return out;
}
