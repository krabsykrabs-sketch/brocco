/**
 * Suspension trainer (TRX). The strap's fixed point says which way the athlete
 * is turned — facing it (rows, squats) or away from it (presses, fallouts) —
 * which is most of what tells these exercises apart.
 */
import type { FigureDef, Pose, Pt } from "../exercise-figure";
import { FL, arm, armA, leg, legA, polar } from "./limbs";

/**
 * A rigid body leaning on its heels: ankle on the floor, one straight line to
 * the head at `deg` (-90 = standing upright, below -90 = leaning back to the left).
 */
function lean(ankle: Pt, deg: number, foot: number): Pick<Pose, "h" | "n" | "p" | "lN" | "lF"> {
  const p = polar(ankle, deg, 34);
  const n = polar(p, deg, 25);
  const knee = polar(ankle, deg, 16);
  const toe = polar(ankle, foot, 8);
  return { p, n, h: polar(n, deg, 9.5), lN: [knee, ankle, toe], lF: [[knee[0] + 1.5, knee[1]], [ankle[0] + 2, ankle[1]], [toe[0] + 2, toe[1]]] };
}
/** Both arms from the neck, the far one a hair behind the near one. */
const both = (n: Pt, a: [Pt, Pt]): Pick<Pose, "aN" | "aF"> => ({ aN: a, aF: [[a[0][0] + 1, a[0][1] - 1.5], [a[1][0] + 1, a[1][1] - 1.5]] });
const leaning = (ankle: Pt, deg: number, foot: number, arms: (n: Pt) => [Pt, Pt]): Pose => {
  const body = lean(ankle, deg, foot);
  return { ...body, ...both(body.n, arms(body.n)) };
};

/** Anchor in front of an athlete facing right, and behind one. */
const AHEAD: Pt = [90, 4];
const BEHIND: Pt = [8, 4];
const hands = (from: Pt): FigureDef["straps"] => ({ from, to: ["wF", "wN"] });
const feet = (from: Pt): FigureDef["straps"] => ({ from, to: ["cF", "cN"] });

// --- Feet in the straps, hands or forearms on the floor ------------------------
const handsDown = (n: Pt): Pick<Pose, "aN" | "aF"> => ({ aN: arm(n, [72, FL - 0.5]), aF: arm([n[0] + 1.5, n[1]], [75, FL - 0.5]) });
const SUSPENDED: Pose = { h: [80.5, 58], n: [72, 62.5], p: [47.5, 67.7], ...handsDown([72, 62.5]), lN: legA([47.5, 67.7], 168, 168, 130), lF: legA([47.5, 67.7], 166, 166, 130) };
const PIKE: Pose = { h: [74, 71.5], n: [69.5, 63], p: [52.5, 45], ...handsDown([69.5, 63]), lN: leg([52.5, 45], [27.5, 68], 1, 125), lF: leg([52.5, 45], [29, 69], 1, 125) };
const TUCK: Pose = { h: [81, 58.5], n: [72.5, 62.5], p: [49, 61], ...handsDown([72.5, 62.5]), lN: leg([49, 61], [38, 73], 1, 150), lF: leg([49, 61], [39.5, 74], 1, 150) };

export const TRX: Record<string, FigureDef> = {
  "trx-rows": {
    straps: hands(AHEAD),
    frames: [
      leaning([64, FL - 1], -124, -35, (n) => armA(n, -28, -28)),
      leaning([64, FL - 1], -106, -35, (n) => arm(n, [n[0] + 7, n[1] + 9])),
    ],
  },
  "trx-y-raise": {
    straps: hands(AHEAD),
    frames: [
      leaning([64, FL - 1], -116, -35, (n) => armA(n, -5, -5)),
      leaning([64, FL - 1], -102, -35, (n) => armA(n, -66, -66)),
    ],
  },
  "trx-biceps-curl": {
    straps: hands(AHEAD),
    frames: [
      leaning([64, FL - 1], -118, -35, (n) => armA(n, -14, -14)),
      leaning([64, FL - 1], -104, -35, (n) => armA(n, -8, -152)),
    ],
  },
  "trx-chest-press": {
    straps: hands(BEHIND),
    frames: [
      leaning([28, FL - 1], -57, 20, (n) => arm(n, [n[0] + 17, n[1] + 16])),
      leaning([28, FL - 1], -43, 20, (n) => arm(n, [n[0] + 5, n[1] + 9])),
    ],
  },
  "trx-triceps-extension": {
    straps: hands(BEHIND),
    frames: [
      leaning([28, FL - 1], -62, 20, (n) => armA(n, -8, -8)),
      leaning([28, FL - 1], -50, 20, (n) => armA(n, 12, -150)),
    ],
  },
  "trx-fallout": {
    straps: hands(BEHIND),
    frames: [
      leaning([28, FL - 1], -70, 20, (n) => armA(n, 62, 62)),
      leaning([28, FL - 1], -46, 20, (n) => armA(n, -28, -28)),
    ],
  },
  "trx-squats": {
    straps: hands(AHEAD),
    frames: [
      { h: [53, 16], n: [52.5, 26], p: [51, 51], ...both([52.5, 26], arm([52.5, 26], [68, 39])), lN: leg([51, 51], [55, FL - 1]), lF: leg([51, 51], [57, FL - 1]) },
      { h: [43, 38], n: [40, 47], p: [34, 71], ...both([40, 47], arm([40, 47], [63, 46])), lN: leg([34, 71], [55, FL - 1]), lF: leg([34, 71], [57, FL - 1]) },
    ],
  },
  "trx-single-leg-squat": {
    straps: hands(AHEAD),
    frames: [
      { h: [53, 16], n: [52.5, 26], p: [51, 51], ...both([52.5, 26], arm([52.5, 26], [68, 39])), lF: leg([51, 51], [55, FL - 1]), lN: legA([51, 51], 60, 60, -20) },
      { h: [42, 39], n: [39, 48], p: [34, 72.5], ...both([39, 48], arm([39, 48], [62, 47])), lF: leg([34, 72.5], [55, FL - 1]), lN: legA([34, 72.5], -4, -4, -75) },
    ],
  },
  "trx-bulgarian-split-squat": {
    straps: { from: [14, 4], to: ["cF"] },
    frames: [
      { h: [49.5, 18.5], n: [48.5, 28], p: [46, 53], aN: armA([48.5, 28], 100, 20), aF: armA([48.5, 28], 92, 12), lN: leg([46, 53], [58, FL - 1]), lF: leg([46, 53], [18, 66], 1, 190) },
      { h: [52, 34.5], n: [49.5, 43.5], p: [43, 67.5], aN: armA([49.5, 43.5], 95, 5), aF: armA([49.5, 43.5], 87, -3), lN: leg([43, 67.5], [58, FL - 1]), lF: leg([43, 67.5], [18, 66], 1, 190) },
    ],
  },
  "trx-hamstring-curl": {
    straps: feet([72, 4]),
    frames: [
      { h: [14, 81], n: [23.5, 83], p: [47, 76], aN: armA([23.5, 83], 4, 3), aF: armA([23.5, 83], 2, 1), lN: leg([47, 76], [80, 70], 1, -80), lF: leg([47, 76], [81, 71.5], 1, -80), z: ["aF", "lF", "torso", "lN", "aN", "head"] },
      { h: [14, 81], n: [23.5, 83], p: [44.5, 69.5], aN: armA([23.5, 83], 4, 3), aF: armA([23.5, 83], 2, 1), lN: leg([44.5, 69.5], [62, 68], 1, -60), lF: leg([44.5, 69.5], [63.5, 69.5], 1, -60), z: ["aF", "lF", "torso", "lN", "aN", "head"] },
    ],
  },
  "trx-plank": {
    straps: feet([14, 4]),
    frames: [
      { h: [80, 71.5], n: [70.5, 73.5], p: [45.5, 74], aN: [[71, 85.5], [83, 85.5]], aF: [[73, 84.5], [85, 84.5]], lN: legA([45.5, 74], 178, 178, 120), lF: legA([45.5, 74], 176, 176, 120) },
    ],
  },
  "trx-pike": { straps: feet([22, 4]), frames: [SUSPENDED, PIKE] },
  "trx-knee-tucks": { straps: feet([22, 4]), frames: [SUSPENDED, TUCK] },
  "trx-mountain-climbers": {
    straps: feet([22, 4]),
    frames: [
      { ...SUSPENDED, lN: leg([47.5, 67.7], [42, 75], 1, 150) },
      { ...SUSPENDED, lF: leg([47.5, 67.7], [43.5, 76], 1, 150) },
    ],
  },
};
