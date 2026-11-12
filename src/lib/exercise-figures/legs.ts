import type { FigureDef, Pose, Pt } from "../exercise-figure";

/** y of a foot or hand resting on the floor (floor line at 90, minus half the limb and its outline). */
export const FL = 86;

/** Standing tall, side view, facing right — the start of most leg work. */
const STAND: Pose = { h: [48, 16], n: [48, 26], p: [47, 51], aN: [[49, 39], [50, 51]], aF: [[47, 39], [48, 51]], lN: [[47, 69], [46, FL - 1], [54, FL]], lF: [[48, 69], [48, FL - 1], [56, FL]] };

// --- Limb helpers ----------------------------------------------------------------
// Poses are easier to get right from "where is the hip, where is the foot" than from
// hand-placed knees: these solve the middle joint so a limb always keeps its length.

const THIGH = 18, SHIN = 16, FOOT = 8, UPPER = 12, FORE = 12;
const r1 = (v: number) => Math.round(v * 10) / 10;
/** A point `len` from `o` in direction `deg` (0 = right, 90 = down, -90 = up). */
const polar = (o: Pt, deg: number, len: number): Pt => [r1(o[0] + Math.cos((deg * Math.PI) / 180) * len), r1(o[1] + Math.sin((deg * Math.PI) / 180) * len)];

/** Middle joint and (reachable) end of a two-segment limb. `bend` 1 = forward for an upright body facing right. */
function reach(root: Pt, end: Pt, l1: number, l2: number, bend: 1 | -1): [Pt, Pt] {
  const dx = end[0] - root[0], dy = end[1] - root[1];
  const full = Math.hypot(dx, dy) || 0.01;
  const d = Math.min(full, l1 + l2 - 0.05);
  const ux = dx / full, uy = dy / full;
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  return [[r1(root[0] + ux * along + bend * uy * off), r1(root[1] + uy * along - bend * ux * off)], [r1(root[0] + ux * d), r1(root[1] + uy * d)]];
}
/** Leg from the hip to an ankle position; `foot` is the direction the toes point (7 = flat on the floor, facing right). */
function leg(hip: Pt, ankle: Pt, bend: 1 | -1 = 1, foot = 7): [Pt, Pt, Pt] {
  const [k, a] = reach(hip, ankle, THIGH, SHIN, bend);
  return [k, a, polar(a, foot, FOOT)];
}
/** Leg by angles: thigh direction, shin direction, foot direction. */
function legA(hip: Pt, thigh: number, shin: number, foot: number): [Pt, Pt, Pt] {
  const k = polar(hip, thigh, THIGH);
  const a = polar(k, shin, SHIN);
  return [k, a, polar(a, foot, FOOT)];
}
/** Arm from the shoulder to a wrist position; `bend` -1 = elbow behind/below for an upright body facing right. */
function arm(shoulder: Pt, wrist: Pt, bend: 1 | -1 = -1): [Pt, Pt] {
  return reach(shoulder, wrist, UPPER, FORE, bend);
}
/** Arm by angles: upper-arm direction, forearm direction. */
function armA(shoulder: Pt, upper: number, fore: number): [Pt, Pt] {
  const e = polar(shoulder, upper, UPPER);
  return [e, polar(e, fore, FORE)];
}

/** A pose moved sideways / up-down as a whole. */
function at(pose: Pose, dx: number, dy = 0): Pose {
  const m = (q: Pt): Pt => [r1(q[0] + dx), r1(q[1] + dy)];
  const out: Pose = { ...pose, h: m(pose.h), n: m(pose.n), p: m(pose.p) };
  for (const k of ["sN", "sF", "pN", "pF"] as const) if (pose[k]) out[k] = m(pose[k]!);
  for (const k of ["aN", "aF", "lN", "lF"] as const) if (pose[k]) (out[k] as Pt[]) = (pose[k] as Pt[]).map(m);
  return out;
}

/** Standing tall with the hands on the hips. */
const STAND_HIPS: Pose = { ...STAND, aN: arm([48, 26], [49, 48]), aF: arm([48, 26], [51, 47]) };
/** The bottom of a lunge: front shin upright, back knee just off the floor, torso tall. Front ankle at x = 58. */
const LUNGE: Pose = { h: [45.5, 32], n: [45, 42], p: [44, 67], aN: arm([45, 42], [45, 63]), aF: arm([45, 42], [47, 62]), lN: leg([44, 67], [58, FL - 1]), lF: legA([44, 67], 112, 198, 70) };

/** The same pose with the left and right limbs exchanged — the other half of an alternating drill in a side view. */
function swapSides(pose: Pose): Pose {
  const out: Pose = { ...pose };
  const sw = (a: "aN" | "lN", b: "aF" | "lF") => {
    const x = pose[a], y = pose[b];
    if (y) (out[a] as Pt[]) = (y as Pt[]).map((q): Pt => [q[0] - 1, q[1]]);
    if (x) (out[b] as Pt[]) = (x as Pt[]).map((q): Pt => [q[0] + 1, q[1]]);
  };
  sw("aN", "aF");
  sw("lN", "lF");
  return out;
}
/** A front-view pose reflected left-right about x = `axis` (near and far sides exchange, so each limb stays on its own side of the body). */
function reflect(pose: Pose, axis = 50): Pose {
  const m = (q: Pt): Pt => [r1(2 * axis - q[0]), q[1]];
  const out: Pose = { h: m(pose.h), n: m(pose.n), p: m(pose.p) };
  const pairs = [["sN", "sF"], ["pN", "pF"], ["aN", "aF"], ["lN", "lF"]] as const;
  for (const [a, b] of pairs) {
    if (pose[a]) (out[b] as unknown) = Array.isArray(pose[a]![0]) ? (pose[a] as Pt[]).map(m) : m(pose[a] as Pt);
    if (pose[b]) (out[a] as unknown) = Array.isArray(pose[b]![0]) ? (pose[b] as Pt[]).map(m) : m(pose[b] as Pt);
  }
  const other: Record<string, string> = { aN: "aF", aF: "aN", lN: "lF", lF: "lN" };
  if (pose.z) out.z = pose.z.map((k) => (other[k] ?? k) as NonNullable<Pose["z"]>[number]);
  return out;
}

/** Paint order for a body lying face up with the head to the right. */
const SUPINE_Z: Pose["z"] = ["lF", "torso", "lN", "aN", "head"];

/** A wall in front of the athlete, close enough to touch with the fingertips. */
const WALL = { t: "line", a: [68.6, 90], b: [68.6, 6] } as const satisfies NonNullable<FigureDef["props"]>[number];

/** Skater jump, front view: landed on the athlete's left leg (right of the picture), the other leg swept behind and across. */
const SKATER: Pose = {
  h: [69, 30], n: [67, 39], p: [65, 58], sN: [75, 40], sF: [59, 39], pN: [70, 58], pF: [60, 59],
  aN: [[83, 48], [88, 58]], aF: [[60, 51], [70, 56]],
  lN: [[73, 71], [71, 84], [73, 87]], lF: [[70, 73], [83, 79], [88, 82]],
  z: ["lF", "torso", "lN", "aF", "aN", "head"],
};
const SKATER_AIR: Pose = {
  h: [50, 13], n: [50, 23], p: [50, 45], sN: [58, 23], sF: [42, 23], pN: [55, 45], pF: [45, 45],
  aN: [[66, 31], [72, 41]], aF: [[34, 31], [28, 41]],
  lN: [[62, 59], [66, 72], [69, 76]], lF: [[38, 59], [34, 72], [31, 76]],
  z: ["lF", "torso", "lN", "aF", "aN", "head"],
};

/** Standing, seen from the front. The athlete's left (`N`) is on the right of the picture. */
const FRONT: Pose = {
  h: [50, 16], n: [50, 26], p: [50, 51], sN: [58, 27], sF: [42, 27], pN: [55, 51], pF: [45, 51],
  aN: [[61, 39], [62, 50]], aF: [[39, 39], [38, 50]],
  lN: [[56, 68], [56, 84], [58, 87]], lF: [[44, 68], [44, 84], [42, 87]],
};
/** Hands clasped at the chest (front view), for shoulders at height `y`, centred on `x`. */
const clasp = (x: number, y: number): Pick<Pose, "aN" | "aF"> => ({ aN: [[x + 11, y + 11], [x + 2, y + 8]], aF: [[x - 11, y + 11], [x - 2, y + 8]] });

/** Running-drill base, side view: left (near) leg is the working leg, standing on the ball of the right foot, opposite arm forward. */
const RUN_N: Pt = [49, 25], RUN_P: Pt = [47, 50];
const RUN: Pose = { h: [50, 15], n: RUN_N, p: RUN_P, aN: armA(RUN_N, 125, 50), aF: armA(RUN_N, 55, -35), lN: legA(RUN_P, 90, 90, 7), lF: leg(RUN_P, [45, 82], 1, 30) };
/** Between two strides: both feet under the body on the balls of the feet (without it the legs would swap in mid-air, as if seated). */
const RUN_SWITCH: Pose = { ...RUN, aN: armA(RUN_N, 100, 20), aF: armA(RUN_N, 85, 5), lN: leg(RUN_P, [44, 82], 1, 30), lF: leg(RUN_P, [47, 82], 1, 30) };
const HIGH_KNEE: Pose = { ...RUN, lN: legA(RUN_P, -3, 92, 5) };
const BUTT_KICK: Pose = { ...RUN, aN: armA(RUN_N, 110, 40), aF: armA(RUN_N, 70, -20), lN: legA(RUN_P, 97, -115, 195) };
/** A-skip: knee above hip height, ankle flexed, and a HOP — the support foot is off the floor (floor drawn at 96). */
const A_SKIP: Pose = at({ ...RUN, aN: armA(RUN_N, 140, 60), aF: armA(RUN_N, 40, -55), lN: legA(RUN_P, -20, 85, -10), lF: legA(RUN_P, 92, 95, 55) }, 0, -4);
const SKIP_LAND: Pose = { ...at(STAND, 0, 6), aN: armA([48, 32], 100, 30), aF: armA([48, 32], 85, 15) };
const KNEE_HUG: Pose = { ...STAND, aN: arm([48, 26], [59, 41]), aF: arm([48, 26], [60, 43]), lN: legA([47, 51], -55, 97, 20), lF: leg([47, 51], [48, FL - 1]) };
const BOUND: Pose = { h: [55, 16], n: [53, 26], p: [48, 50], aN: armA([53, 26], 140, 80), aF: armA([53, 26], 30, -50), lN: legA([48, 50], -5, 80, 10), lF: legA([48, 50], 135, 190, 150) };

export const LEGS: Record<string, FigureDef> = {
  squats: {
    frames: [
      { ...STAND, aN: [[58, 30], [69, 31]], aF: [[59, 28], [70, 29]] },
      { h: [43, 33], n: [45, 42], p: [33, 62], aN: [[56, 45], [67, 45]], aF: [[57, 43], [68, 43]], lN: [[51, 64], [46, FL - 1], [54, FL]], lF: [[52, 63], [48, FL - 1], [56, FL]] },
    ],
  },
  "glute-bridge": {
    frames: [
      { h: [84, 81], n: [75, 82], p: [48, 83], aN: [[64, 85], [53, 86]], lN: [[33, 66], [24, FL - 1], [16, FL]], lF: [[35, 65], [27, FL - 1], [19, FL]], z: ["lF", "torso", "lN", "aN", "head"] },
      { h: [84, 81], n: [75, 81], p: [49, 66], aN: [[64, 85], [53, 86]], lN: [[31, 63], [24, FL - 1], [16, FL]], lF: [[33, 62], [27, FL - 1], [19, FL]], z: ["lF", "torso", "lN", "aN", "head"] },
    ],
  },
  "single-leg-glute-bridge": {
    frames: [
      { h: [84, 81], n: [75, 82], p: [48, 83], aN: [[64, 85], [53, 86]], lN: leg([48, 83], [26, FL - 1], -1, 173), lF: legA([48, 83], 193, 193, -95), z: SUPINE_Z },
      { h: [84, 81], n: [75, 81], p: [49, 66], aN: [[64, 85], [53, 86]], lN: leg([49, 66], [26, FL - 1], -1, 173), lF: legA([49, 66], 190, 190, -100), z: SUPINE_Z },
    ],
  },
  // Seen from the front and a little above: the knees come towards the viewer (down the picture), so the open legs make a diamond.
  clamshells: {
    frames: [
      { h: [85, 67], n: [75, 67], p: [50, 70], sN: [74, 61], sF: [75, 74], pN: [50, 65], pF: [50, 74], aN: [[63, 55], [54, 62]], aF: [[86, 75], [96, 73]], lN: [[36, 78], [24, 73], [19, 75]], lF: [[36, 86], [24, 78], [19, 80]] },
      { h: [85, 67], n: [75, 67], p: [50, 70], sN: [74, 61], sF: [75, 74], pN: [50, 65], pF: [50, 74], aN: [[63, 55], [54, 62]], aF: [[86, 75], [96, 73]], lN: [[36, 59], [24, 73], [19, 75]], lF: [[36, 86], [24, 78], [19, 80]] },
    ],
  },
  // Seen from behind and a little above, kneeling on a mat: the back recedes to the shoulders, the arms are the far
  // pair of "table legs", the lower legs point at the viewer. No floor line — the mat is the ground.
  // Seen from directly above (head at the top, crawling position): a side
  // view can't tell a fire hydrant from a donkey kick, and from above the
  // bent knee swinging OUT to the side is the whole picture.
  "fire-hydrants": {
    floor: null,
    frames: [
      { h: [50, 20], n: [50, 29], p: [50, 56], sN: [41, 30], sF: [59, 30], pN: [44, 56], pF: [56, 56], aN: [[40, 20], [40, 10]], aF: [[60, 20], [60, 10]], lN: [[44, 60], [44, 78], [44, 86]], lF: [[56, 60], [56, 78], [56, 86]], z: ["lF", "lN", "aF", "aN", "torso", "head"] },
      { h: [50, 20], n: [50, 29], p: [50, 56], sN: [41, 30], sF: [59, 30], pN: [44, 56], pF: [56, 56], aN: [[40, 20], [40, 10]], aF: [[60, 20], [60, 10]], lN: [[27, 58], [27, 76], [27, 84]], lF: [[56, 60], [56, 78], [56, 86]], z: ["lF", "lN", "aF", "aN", "torso", "head"] },
    ],
  },
  "donkey-kicks": {
    frames: [
      { h: [76, 59], n: [67, 62], p: [42, 67], aN: [[68, 74], [69, FL]], aF: [[70, 74], [71, FL]], lN: [[41, 85], [25, 86], [17, 87]], lF: [[43, 85], [27, 86], [19, 87]] },
      { h: [76, 59], n: [67, 62], p: [42, 67], aN: [[68, 74], [69, FL]], aF: [[70, 74], [71, FL]], lN: legA([42, 67], 180, -90, 180), lF: [[43, 85], [27, 86], [19, 87]] },
    ],
  },
  "hip-thrust": {
    props: [{ t: "box", x: 66, y: 72, w: 24, h: 18 }],
    frames: [
      { h: [77, 58], n: [69, 65], p: [51, 82], aN: arm([69, 65], [52, 79], -1), lN: leg([51, 82], [28, FL - 1], -1, 173), lF: leg([51, 82], [31, FL - 1], -1, 173), z: SUPINE_Z },
      { h: [79, 62], n: [70, 66], p: [45, 67], aN: arm([70, 66], [47, 65], -1), lN: leg([45, 67], [28, FL - 1], -1, 173), lF: leg([45, 67], [31, FL - 1], -1, 173), z: SUPINE_Z },
    ],
  },
  "hamstring-slider-curl": {
    frames: [
      { h: [84, 81], n: [75, 81], p: [50, 68], aN: [[64, 85], [53, 86]], lN: leg([50, 68], [27, FL], -1, -110), lF: leg([50, 68], [30, FL], -1, -110), z: SUPINE_Z },
      { h: [84, 81], n: [75, 81], p: [52, 76], aN: [[64, 85], [53, 86]], lN: leg([52, 76], [20, FL], -1, -110), lF: leg([52, 76], [23, FL], -1, -110), z: SUPINE_Z },
    ],
    key: 0,
  },
  "nordic-hamstring-curl": {
    props: [{ t: "box", x: 20, y: 76, w: 7, h: 5.5, front: true }],
    frames: [
      { h: [41, 32], n: [40, 42], p: [40, 67], aN: armA([40, 42], 80, -30), aF: armA([40, 42], 70, -35), lN: [[40, 85], [24, 86], [16, 87]], lF: [[42, 85], [26, 86], [18, 87]] },
      { h: [77.5, 47.5], n: [70.4, 54.6], p: [52.7, 72.3], aN: armA([70.4, 54.6], 100, 0), aF: armA([70.4, 54.6], 90, -5), lN: [[40, 85], [24, 86], [16, 87]], lF: [[42, 85], [26, 86], [18, 87]] },
    ],
  },
  // Reverse: the front foot stays, the other steps BACK. Forward: the back foot stays, the lead leg steps FORWARD.
  "reverse-lunges": { frames: [at(STAND_HIPS, 12), LUNGE] },
  "forward-lunges": { frames: [at(STAND_HIPS, -17), at(LUNGE, 14)] },
  "split-squat": {
    frames: [
      { h: [43.5, 21], n: [43, 31], p: [43, 56], aN: arm([43, 31], [44, 52]), aF: arm([43, 31], [46, 51]), lN: leg([43, 56], [58, FL - 1]), lF: leg([43, 56], [27, FL - 1], 1, 7) },
      { h: [43.5, 32], n: [43, 42], p: [43, 67], aN: arm([43, 42], [44, 63]), aF: arm([43, 42], [46, 62]), lN: leg([43, 67], [58, FL - 1]), lF: leg([43, 67], [25, 80], 1, 65) },
    ],
  },
  "bulgarian-split-squat": {
    props: [{ t: "box", x: 10, y: 73, w: 20, h: 17 }],
    frames: [
      { h: [47.5, 19], n: [47, 29], p: [46, 54], aN: arm([47, 29], [47, 50]), aF: arm([47, 29], [49, 49]), lN: leg([46, 54], [56, FL - 1]), lF: leg([46, 54], [25, 68], 1, 170) },
      { h: [46.5, 33], n: [45, 43], p: [42, 68], aN: arm([45, 43], [43, 64]), aF: arm([45, 43], [45, 63]), lN: leg([42, 68], [56, FL - 1]), lF: leg([42, 68], [25, 68], 1, 170) },
    ],
  },
  "step-ups": {
    props: [{ t: "box", x: 55, y: 80, w: 26, h: 10 }],
    frames: [
      { h: [51, 18], n: [50, 28], p: [47, 53], aN: armA([50, 28], 100, 60), aF: armA([50, 28], 75, 20), lN: leg([47, 53], [62, 75]), lF: leg([47, 53], [41, FL - 1]) },
      { h: [62.5, 8.5], n: [62, 18], p: [62, 43], aN: armA([62, 18], 110, 80), aF: armA([62, 18], 60, -20), lN: leg([62, 43], [62, 75]), lF: legA([62, 43], 5, 92, 15) },
    ],
  },
  "single-leg-deadlift": {
    frames: [
      { ...STAND, lN: leg([47, 51], [48, FL - 1]), lF: legA([47, 51], 100, 118, 50) },
      { h: [80.5, 48], n: [71, 50], p: [46, 51.3], aN: [[71.5, 62], [72, 74]], aF: [[69.5, 62], [70, 74]], lN: leg([46, 51.3], [48, FL - 1]), lF: legA([46, 51.3], 182, 182, 100) },
    ],
  },
  "pistol-squat": {
    frames: [
      { h: [46.5, 16], n: [46, 26], p: [45, 51], aN: armA([46, 26], 12, 2), aF: armA([46, 26], 6, -4), lF: leg([45, 51], [46, FL - 1]), lN: legA([45, 51], 58, 58, -25) },
      { h: [52, 49], n: [46, 57], p: [30, 76], aN: armA([46, 57], -12, -18), aF: armA([46, 57], -18, -24), lF: leg([30, 76], [46, FL - 1]), lN: legA([30, 76], 3, 3, -75) },
    ],
  },
  "wall-sit": {
    props: [{ t: "line", a: [30, 90], b: [30, 18] }],
    frames: [
      { h: [38, 33], n: [37, 43], p: [37, 68], aN: [[38, 55], [42, 66]], lN: [[55, 68], [55, FL - 1], [63, FL]], lF: [[56, 67], [57, FL - 1], [65, FL]] },
    ],
  },
  "good-mornings": {
    frames: [
      { ...STAND, aN: [[55, 17], [46, 15]], aF: [[56, 19], [47, 17]] },
      { h: [75, 44.8], n: [65.1, 46.5], p: [41, 53], aN: [[75.6, 50.9], [75.2, 41.7]], aF: [[76.5, 52], [76, 43]], lN: leg([41, 53], [46, FL - 1]), lF: leg([41, 53], [48, FL - 1]) },
    ],
  },
  // The floor is drawn lower (97) so that the jump has room for both the air under the feet and the arms above the head.
  "jump-squats": {
    floor: 97,
    frames: [
      { h: [43, 40], n: [45, 49], p: [33, 69], aN: armA([45, 49], 135, 140), aF: armA([45, 49], 125, 130), lN: leg([33, 69], [46, 92]), lF: leg([33, 69], [48, 92]) },
      { h: [48.5, 8.5], n: [48, 18], p: [47, 43], aN: armA([48, 18], -30, -35), aF: armA([48, 18], -20, -25), lN: legA([47, 43], 90, 92, 60), lF: legA([47, 43], 86, 90, 60) },
    ],
  },
  "box-jumps": {
    props: [{ t: "box", x: 58, y: 70, w: 32, h: 20 }],
    frames: [
      { h: [43, 29], n: [38, 38], p: [26, 60], aN: armA([38, 38], 140, 155), aF: armA([38, 38], 130, 145), lN: leg([26, 60], [34, FL - 1]), lF: leg([26, 60], [36, FL - 1]) },
      { h: [61, 9], n: [56, 18], p: [46, 41], aN: armA([56, 18], 0, -30), aF: armA([56, 18], 10, -20), lN: legA([46, 41], 20, 110, 50), lF: legA([46, 41], 14, 105, 50) },
      { h: [76, 18], n: [71, 27], p: [59, 49], aN: armA([71, 27], 50, 10), aF: armA([71, 27], 40, 0), lN: leg([59, 49], [69, 65]), lF: leg([59, 49], [71, 65]) },
    ],
  },
  "broad-jump": {
    frames: [
      { h: [38, 40], n: [32, 48], p: [15, 66], aN: armA([32, 48], 150, 160), aF: armA([32, 48], 140, 150), lN: leg([15, 66], [24, FL - 1]), lF: leg([15, 66], [26, FL - 1]) },
      { h: [79, 15], n: [73, 23], p: [61, 45], aN: armA([73, 23], 10, -15), aF: armA([73, 23], 20, -5), lN: legA([61, 45], 25, 105, 30), lF: legA([61, 45], 18, 100, 30) },
    ],
  },
  "pogo-hops": {
    floor: 96,
    frames: [
      { h: [48, 23], n: [48, 33], p: [47, 58], aN: armA([48, 33], 100, 25), aF: armA([48, 33], 92, 18), lN: leg([47, 58], [46, 91]), lF: leg([47, 58], [48, 91]) },
      { h: [48, 9], n: [48, 19], p: [47, 44], aN: armA([48, 19], 100, 25), aF: armA([48, 19], 92, 18), lN: legA([47, 44], 88, 92, 62), lF: legA([47, 44], 84, 90, 62) },
    ],
  },
  // Front view, three frames so the leap between the two landings is drawn: land left, in the air, land right.
  "skater-jumps": {
    frames: [SKATER, SKATER_AIR, reflect(SKATER)],
  },
  // Calf raises: the toes never move, the ankle (heel) rises 5.5 and the whole body with it.
  "calf-raises-straight-knee": {
    props: [WALL],
    frames: [
      { ...STAND, aN: arm([48, 26], [64.5, 36]) },
      { ...at(STAND, 3.3, -5.5), aN: arm([51.3, 20.5], [64.5, 33]), lN: leg([50.3, 45.5], [49.3, 79.5], 1, 54), lF: leg([50.3, 45.5], [51.3, 79.5], 1, 54) },
    ],
  },
  "calf-raises-bent-knee": {
    props: [WALL],
    frames: [
      { h: [43.5, 22], n: [43, 32], p: [40, 57], aN: arm([43, 32], [64.5, 41]), aF: [[42, 44], [44, 56]], lN: leg([40, 57], [46, FL - 1]), lF: leg([40, 57], [48, FL - 1]) },
      { h: [46.8, 16.5], n: [46.3, 26.5], p: [43.3, 51.5], aN: arm([46.3, 26.5], [64.5, 38]), aF: [[45.3, 38.5], [47.3, 50.5]], lN: leg([43.3, 51.5], [49.3, 79.5], 1, 54), lF: leg([43.3, 51.5], [51.3, 79.5], 1, 54) },
    ],
  },
  "single-leg-calf-raise": {
    props: [WALL],
    frames: [
      { ...STAND, aN: arm([48, 26], [64.5, 36]), lN: leg([47, 51], [46, FL - 1]), lF: legA([47, 51], 80, 160, 110) },
      { ...at(STAND, 3.3, -5.5), aN: arm([51.3, 20.5], [64.5, 33]), lN: leg([50.3, 45.5], [49.3, 79.5], 1, 54), lF: legA([50.3, 45.5], 80, 160, 110) },
    ],
  },
  "lateral-lunges": {
    frames: [
      { h: [50, 19], n: [50, 29], p: [50, 54], sN: [58, 30], sF: [42, 30], pN: [55, 54], pF: [45, 54], ...clasp(50, 30), lN: [[62.5, 69], [70, 84], [73, 87]], lF: [[37.5, 69], [30, 84], [27, 87]] },
      { h: [60, 32], n: [59, 42], p: [57, 63], sN: [67, 43], sF: [51, 42], pN: [62, 63], pF: [52, 63], ...clasp(59, 42), lN: [[74, 69], [70, 84], [73, 87]], lF: [[41, 73.5], [30, 84], [27, 87]] },
    ],
  },
  "curtsy-lunge": {
    frames: [
      { ...FRONT, ...clasp(50, 27) },
      { h: [51, 28], n: [51, 38], p: [50, 62], sN: [59, 39], sF: [43, 39], pN: [55, 62], pF: [45, 62], ...clasp(51, 39), lN: [[58, 73], [56, 84], [58, 87]], lF: [[59, 77], [73, 82], [78, 85]] },
    ],
  },
  "lateral-band-walks": {
    band: ["kN", "kF"],
    frames: [
      { h: [46, 27], n: [46, 37], p: [46, 60], sN: [54, 37], sF: [38, 37], pN: [51, 60], pF: [41, 60], aN: [[61, 47], [54, 57]], aF: [[31, 47], [38, 57]], lN: [[54, 73], [53, 84], [55, 87]], lF: [[38, 73], [39, 84], [37, 87]] },
      { h: [54, 27], n: [54, 37], p: [54, 60], sN: [62, 37], sF: [46, 37], pN: [59, 60], pF: [49, 60], aN: [[69, 47], [62, 57]], aF: [[39, 47], [46, 57]], lN: [[69, 72], [72, 84], [74, 87]], lF: [[42, 73], [39, 84], [37, 87]] },
    ],
  },
  // The free foot goes round three points in front of the body — "drawing" with the toes.
  "single-leg-balance-write-the-alphabet": {
    loop: "cycle",
    frames: [[[60, 64], [66, 71], [68, 76]], [[57, 64], [52, 73], [51, 78]], [[59, 66], [60, 78], [61, 83]]].map((lN): Pose => ({
      h: [48, 16], n: [48, 26], p: [48, 51], sN: [56, 27], sF: [40, 27], pN: [53, 51], pF: [43, 51],
      aN: [[67, 31], [78, 29]], aF: [[29, 31], [18, 29]],
      lN: lN as [Pt, Pt, Pt], lF: [[45, 68], [47, 84], [45, 87]],
      z: ["aF", "lF", "torso", "lN", "aN", "head"],
    })),
  },
  "high-knees": { frames: [HIGH_KNEE, RUN_SWITCH, swapSides(HIGH_KNEE)], key: 0 },
  "butt-kicks": { frames: [BUTT_KICK, RUN_SWITCH, swapSides(BUTT_KICK)], key: 0 },
  // Knee drive with a hop, a landing on both feet between the two sides.
  "a-skips": { floor: 96, frames: [A_SKIP, SKIP_LAND, swapSides(A_SKIP)], key: 0 },
  // Knee up → the lower leg snaps out forward → the foot paws down to the floor.
  "b-skips": {
    loop: "cycle",
    key: 1,
    frames: [
      { ...RUN, lN: legA(RUN_P, -15, 95, 10) },
      { ...RUN, lN: legA(RUN_P, -8, 8, -70) },
      { ...RUN, aN: armA(RUN_N, 100, 30), aF: armA(RUN_N, 85, 15), lN: leg(RUN_P, [54, FL - 1]) },
    ],
  },
  // Sideways grapevine, front view: the trailing leg crosses in FRONT, the feet step apart, then it crosses BEHIND.
  carioca: {
    frames: [
      { ...FRONT, pN: [54, 51], pF: [46, 51], aN: [[69, 33], [80, 36]], aF: [[31, 33], [20, 36]], lN: [[53, 68], [50, 84], [48, 87]], lF: [[56, 67], [63, 83], [66, 86]], z: ["aF", "lN", "torso", "lF", "aN", "head"] },
      { ...FRONT, aN: [[69, 33], [80, 36]], aF: [[31, 33], [20, 36]], lN: [[60, 68], [65, 84], [68, 87]], lF: [[40, 68], [35, 84], [32, 87]] },
      { ...FRONT, pN: [54, 51], pF: [46, 51], aN: [[69, 33], [80, 36]], aF: [[31, 33], [20, 36]], lN: [[53, 68], [50, 84], [48, 87]], lF: [[56, 67], [63, 83], [66, 86]] },
    ],
    key: 0,
  },
  bounding: {
    frames: [BOUND, { h: [51, 22], n: [50, 32], p: [47, 57], aN: armA([50, 32], 100, 30), aF: armA([50, 32], 85, 15), lN: leg([47, 57], [47, 83], 1, 25), lF: legA([47, 57], 60, 170, 120) }, swapSides(BOUND)],
    key: 0,
  },
  // A rail behind the athlete to hold; the near leg swings forward and back.
  "leg-swings": {
    props: [{ t: "line", a: [20, 49], b: [80, 49], w: 2 }, { t: "line", a: [22, 49], b: [22, 90] }, { t: "line", a: [78, 49], b: [78, 90] }],
    frames: [
      { ...STAND, aF: [[50, 38], [53, 48]], aN: arm([48, 26], [45, 48]), lN: legA([47, 51], -18, -18, -90), lF: leg([47, 51], [48, FL - 1]) },
      { ...STAND, aF: [[50, 38], [53, 48]], aN: arm([48, 26], [45, 48]), lN: legA([47, 51], 128, 133, 200), lF: leg([47, 51], [48, FL - 1]) },
    ],
    key: 0,
  },
  "walking-knee-hugs": { frames: [KNEE_HUG, STAND, swapSides(KNEE_HUG)], key: 0 },
};
