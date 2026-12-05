import type { FigureDef, Pose, Pt } from "../exercise-figure";

/** y of a foot or hand resting on the floor. */
const FL = 86;

// --- Bar work (front view) ---------------------------------------------------
// A hanging body is taller than the canvas at the standing proportions, so the
// bar figures are drawn a little smaller (arm 18, torso 20, leg 27) and the
// floor is pushed to the bottom edge: the gap under the feet is the point.
const BAR = 18;
export const BAR_FLOOR = 99;
const mir = (q: Pt): Pt => [100 - q[0], q[1]];

/** Hanging from the bar, front view. `sy` shoulder height, `hy` head, `py` pelvis; the arm is given for the left of the picture and mirrored. */
function onBar(sy: number, hy: number, elbow: Pt, o: { py?: number; wrist?: Pt; aF?: [Pt, Pt] } = {}): Pose {
  const py = o.py ?? sy + 20;
  const wrist = o.wrist ?? [33, BAR];
  return {
    h: [50, hy], n: [50, sy], p: [50, py],
    sN: [42, sy], sF: [58, sy], pN: [44.5, py], pF: [55.5, py],
    aN: [elbow, wrist], aF: o.aF ?? [mir(elbow), mir(wrist)],
    lN: [[44.5, py + 13], [44.5, py + 25], [43.5, py + 28.5]],
    lF: [[55.5, py + 13], [55.5, py + 25], [56.5, py + 28.5]],
  };
}

export const DEAD_HANG = onBar(34, 25, [37.5, 26]);
export const CHIN_OVER = onBar(17.5, 8, [37.5, 25.5]);
export const BAR_PROP: FigureDef["props"] = [{ t: "line", a: [22, BAR], b: [78, BAR], w: 2.4, front: true }];

// --- Standing bases ----------------------------------------------------------
/** Standing tall, side view, facing right. */
const STAND: Pose = { h: [48, 16], n: [48, 26], p: [47, 51], aN: [[49, 39], [50, 51]], aF: [[47, 39], [48, 51]], lN: [[47, 69], [46, FL - 1], [54, FL]], lF: [[48, 69], [48, FL - 1], [56, FL]] };
/** Standing tall, front view, feet a little apart. */
const FRONT: Pose = {
  h: [50, 16], n: [50, 26], p: [50, 51], sN: [42, 27], sF: [58, 27], pN: [45, 51], pF: [55, 51],
  aN: [[39.5, 39], [39, 51]], aF: [[60.5, 39], [61, 51]],
  lN: [[44, 69], [43.5, 84.5], [40.5, 86]], lF: [[56, 69], [56.5, 84.5], [59.5, 86]],
};
/** Paint order for a front view whose far arm must not hide behind the torso. */
const ARMS_FRONT: Pose["z"] = ["lF", "torso", "lN", "aF", "aN", "head"];
/** Seated on a box, side view, leaning a little forward. */
const SEAT: Pose = { h: [52.5, 33.5], n: [49, 42.5], p: [40, 66], lN: [[58, 67], [58, FL - 1], [66, FL]], lF: [[60, 66.5], [60.5, FL - 1], [68.5, FL]] };
const SEAT_BOX: FigureDef["props"] = [{ t: "box", x: 28, y: 71, w: 22, h: 19 }];
/** Lying face down seen from above, head at the top of the picture. */
const PRONE_TOP: Pose = {
  h: [50, 22], n: [50, 31], p: [50, 56], sN: [42, 32], sF: [58, 32], pN: [45.5, 56], pF: [54.5, 56],
  lN: [[46, 74], [46.5, 91], [46, 97]], lF: [[54, 74], [53.5, 91], [54, 97]],
};

/** Sitting on the floor, side view: the working leg straight out, the other knee up. */
const SIT: Pose = { h: [26.5, 47.5], n: [27, 57], p: [30, 81.5], aN: [[32, 68], [42, 75]], aF: [[33, 67.5], [43, 74]], lN: [[48, 82.5], [66, 83.5], [73, 80]], lF: [[43, 69], [50, FL - 1], [58, FL]] };
/** Long sitting seen from above and in front: head at the top, legs toward the viewer. */
const SIT_TOP: Pose = {
  h: [50, 14], n: [50, 22], p: [50, 36], sN: [42, 23], sF: [58, 23], pN: [45, 36], pF: [55, 36],
  aN: [[36, 31], [35, 41]], aF: [[64, 31], [65, 41]],
  lN: [[44, 54], [43, 72], [41.5, 79.8]], lF: [[56.5, 54], [58, 72], [59, 79.5]],
  z: ["torso", "lF", "lN", "aF", "aN", "head"],
};

export const UPPER: Record<string, FigureDef> = {
  hang: {
    floor: BAR_FLOOR,
    props: [{ t: "box", x: 34, y: 11, w: 32, h: 8 }],
    frames: [onBar(37, 28, [39.5, 28.5], { wrist: [40, 20], py: 57 })],
  },
  "pull-ups": { floor: BAR_FLOOR, props: BAR_PROP, frames: [DEAD_HANG, CHIN_OVER] },
  "negative-pull-ups": { floor: BAR_FLOOR, props: BAR_PROP, frames: [CHIN_OVER, DEAD_HANG] },
  "lock-off": {
    floor: BAR_FLOOR,
    props: BAR_PROP,
    frames: [{ ...onBar(20.5, 11, [35.6, 27.1], { wrist: [37, BAR], aF: [[60.5, 29.5], [61.5, 38.5]] }), z: ["lF", "torso", "lN", "aF", "aN", "head"] }],
  },
  "scapular-pulls": {
    floor: BAR_FLOOR,
    props: BAR_PROP,
    frames: [
      { ...onBar(34, 28.5, [37.5, 26], { py: 55 }) },
      { ...onBar(34, 23.5, [37.5, 26], { py: 51 }), n: [50, 33] },
    ],
  },
  "inverted-rows": {
    props: [{ t: "line", a: [58.2, 90], b: [58.2, 46.9] }, { t: "circle", c: [58.2, 46.9], r: 1.8, front: true }],
    frames: [
      { h: [81.8, 61], n: [72.9, 64.3], p: [49.8, 72.7], aN: [[65.5, 55.6], [58.2, 46.9]], aF: [[66.5, 55.1], [59, 46.5]], lN: [[32.9, 78.8], [16, 85], [18, 77]], lF: [[34.9, 78.3], [18, 85], [20, 77]] },
      { h: [75.2, 41.8], n: [67.75, 47.7], p: [48.4, 62.8], aN: [[62.1, 58.3], [58.2, 46.9]], aF: [[63.3, 57.8], [59, 46.5]], lN: [[34.2, 73.9], [20, 85], [24, 78]], lF: [[36.2, 73.4], [22, 85], [26, 78]] },
    ],
  },
  "band-pull-aparts": {
    band: ["wN", "wF"],
    frames: [
      { ...FRONT, aN: [[39, 27.5], [36, 28]], aF: [[61, 27.5], [64, 28]], z: ARMS_FRONT },
      { ...FRONT, aN: [[30, 27.5], [18, 28]], aF: [[70, 27.5], [82, 28]], z: ARMS_FRONT },
    ],
  },
  "face-pulls": {
    band: [[92, 18], "wN"],
    props: [{ t: "line", a: [92, 90], b: [92, 12], w: 2 }],
    frames: [
      { ...STAND, aN: [[58, 24], [69.5, 20.5]], aF: [[59, 23], [70.5, 19.5]] },
      { ...STAND, aN: [[41.5, 24.5], [53.5, 20]], aF: [[41, 23.5], [53, 18.5]], z: ["aF", "lF", "torso", "lN", "head", "aN"] },
    ],
  },
  "shoulder-external-rotation": {
    band: ["wN", "wF"],
    frames: [
      { ...FRONT, aN: [[41, 39], [44, 41.5]], aF: [[59, 39], [56, 41.5]], z: ARMS_FRONT },
      { ...FRONT, aN: [[41, 39], [29, 40]], aF: [[59, 39], [71, 40]], z: ARMS_FRONT },
    ],
  },
  "wall-slides": {
    props: [{ t: "box", x: 20, y: 3, w: 60, h: 87 }],
    frames: [
      { ...FRONT, aN: [[30, 28], [30, 16]], aF: [[70, 28], [70, 16]], z: ARMS_FRONT },
      { ...FRONT, aN: [[36, 16.6], [30, 6.2]], aF: [[64, 16.6], [70, 6.2]], z: ARMS_FRONT },
    ],
  },
  "ytw-raises": {
    floor: null,
    frames: [
      { ...PRONE_TOP, aN: [[35.5, 22], [29, 12]], aF: [[64.5, 22], [71, 12]], z: ARMS_FRONT },
      { ...PRONE_TOP, aN: [[30, 32], [18, 32]], aF: [[70, 32], [82, 32]], z: ARMS_FRONT },
      { ...PRONE_TOP, aN: [[31.5, 38], [28, 27]], aF: [[68.5, 38], [72, 27]], z: ARMS_FRONT },
    ],
  },
  "wrist-curls": {
    props: SEAT_BOX,
    weights: "N",
    frames: [
      { ...SEAT, aN: [[61, 61], [63, 65.6]], aF: [[47, 54.5], [56, 61]] },
      { ...SEAT, aN: [[61, 61], [63.5, 56.7]], aF: [[47, 54.5], [56, 61]] },
    ],
  },
  "reverse-wrist-curls": {
    props: SEAT_BOX,
    weights: "N",
    frames: [
      { ...SEAT, aN: [[61, 61], [62, 65.9]], aF: [[47, 54.5], [56, 61]] },
      { ...SEAT, aN: [[61, 61], [65.3, 58.5]], aF: [[47, 54.5], [56, 61]] },
    ],
  },

  // --- Mobility / warm-up / recovery -------------------------------------------
  "calf-stretch-wall": {
    props: [{ t: "line", a: [83, 90], b: [83, 8], w: 2 }],
    frames: [
      { h: [64.5, 24.7], n: [59.9, 33.2], p: [48.6, 55.5], aN: [[70.5, 39.5], [79.5, 37]], aF: [[71, 37.5], [79.5, 34.5]], lN: [[38.3, 70.2], [28, FL - 1], [36, FL]], lF: [[62.4, 67], [62, FL - 1], [70, FL]] },
    ],
  },
  "couch-stretch": {
    props: [{ t: "line", a: [18.5, 90], b: [18.5, 20], w: 2 }],
    frames: [
      { h: [36, 34], n: [35, 43.5], p: [33, 68.5], aN: [[40, 54.5], [49, 62]], aF: [[41, 53.5], [50, 61]], lN: [[26, 85.5], [24, 67.5], [23.5, 59.5]], lF: [[51, 67.5], [51, FL - 1], [59, FL]] },
    ],
  },
  "quad-stretch-standing": {
    frames: [
      { ...STAND, aN: [[41.5, 36.5], [36, 48.5]], aF: [[53, 37], [60, 45]], lN: [[44, 68.7], [36, 52.6], [34.5, 44.8]], lF: [[48, 69], [48, FL - 1], [56, FL]] },
    ],
  },
  "worlds-greatest-stretch": {
    frames: [
      { h: [79, 57], n: [71, 62.2], p: [49.5, 75], aN: [[67, 74], [63, 85.5]], aF: [[70.5, 50], [70, 38]], lN: [[32.5, 80], [15.5, 83.5], [13, 86.5]], lF: [[66, 68], [66, FL - 1], [74, FL]] },
    ],
  },
  "knee-to-wall-ankle": {
    props: [{ t: "line", a: [81, 90], b: [81, 14], w: 2 }],
    frames: [
      { h: [57, 33], n: [55, 42.5], p: [50, 67], aN: [[66.5, 42], [78, 42]], aF: [[67, 40.5], [78, 40]], lN: [[67, 69], [64, FL - 1], [72, FL]], lF: [[52, 85], [34, 85], [26, 86]] },
      { h: [63.5, 34], n: [62, 43.5], p: [58, 68], aN: [[71, 50], [78, 42]], aF: [[71.5, 48], [78, 40]], lN: [[76, 72], [64, FL - 1], [72, FL]], lF: [[52, 85], [34, 85], [26, 86]] },
    ],
  },
  "kneeling-hip-flexor-stretch": {
    frames: [
      { h: [47.5, 35], n: [47, 44.5], p: [46, 69.5], aN: [[53, 55], [60, 63]], aF: [[54, 54], [61, 62]], lF: [[36, 84.5], [18, 85.5], [11, 86.5]], lN: [[63.5, 67.3], [62, FL - 1], [70, FL]] },
    ],
  },
  "chest-stretch-doorway": {
    props: [{ t: "line", a: [26.5, 90], b: [26.5, 5], w: 2 }, { t: "line", a: [74, 90], b: [74, 5], w: 2 }, { t: "line", a: [26.5, 5], b: [74, 5], w: 2 }],
    frames: [{ ...FRONT, aN: [[30, 28], [30, 16]], z: ARMS_FRONT }],
  },
  "foam-roll-quads": {
    props: [{ t: "circle", c: [44, 84.9], r: 4.5 }],
    frames: [
      { h: [83, 69], n: [74.5, 73], p: [50, 74.5], aN: [[78, 85], [89, 85.5]], aF: [[79.5, 84.5], [90.5, 85]], lN: [[32, 75], [14, 77], [6.5, 80]], lF: [[33, 73.5], [15, 75], [7.5, 78]] },
      { h: [91, 69], n: [82.5, 73], p: [58, 74.5], aN: [[78, 85], [89, 85.5]], aF: [[79.5, 84.5], [90.5, 85]], lN: [[40, 75], [22, 77], [14.5, 80]], lF: [[41, 73.5], [23, 75], [15.5, 78]] },
    ],
  },
  "foam-roll-calves": {
    props: [{ t: "circle", c: [66, 84.9], r: 4.5 }],
    frames: [
      { h: [17, 52.5], n: [18, 62], p: [38, 77], aN: [[18, 74], [18, 85.5]], aF: [[20, 74], [20.5, 85.5]], lF: [[56, 76], [74, 75.5], [76, 67.5]], lN: [[56, 73.5], [73.5, 71], [76.5, 63.5]] },
      { h: [23, 53], n: [24, 62.5], p: [44, 77], aN: [[20.5, 74], [18, 85.5]], aF: [[22.5, 74], [20.5, 85.5]], lF: [[62, 76], [80, 75.5], [82, 67.5]], lN: [[62, 73.5], [79.5, 71], [82.5, 63.5]] },
    ],
  },
  "arm-circles": {
    loop: "cycle",
    frames: [
      { ...STAND, aN: [[60, 26], [72, 26]], aF: [[60, 24.5], [72, 24]] },
      { ...STAND, aN: [[48, 15], [48.5, 4.5]], aF: [[49.5, 15], [50.5, 4.5]] },
      { ...STAND, aN: [[37.5, 32], [27, 38]], aF: [[37, 30.5], [26.5, 36]] },
    ],
  },
  "hip-circles": {
    loop: "cycle",
    frames: [
      { h: [50, 16], n: [50, 26], p: [44, 51], sN: [42, 27], sF: [58, 27], pN: [39, 51], pF: [49, 51], aN: [[32.5, 36.5], [36, 49]], aF: [[62.5, 39.5], [52.5, 49]], lN: [[37.5, 68], [38, 84.5], [35, 86]], lF: [[55.5, 67.7], [62, 84.5], [65, 86]], z: ARMS_FRONT },
      { h: [50, 16], n: [50, 26], p: [50, 52], sN: [42, 27], sF: [58, 27], pN: [45, 52], pF: [55, 52], aN: [[34.5, 38], [41.5, 49.5]], aF: [[65.5, 38], [58.5, 49.5]], lN: [[41.5, 68.5], [38, 84.5], [35, 86]], lF: [[58.5, 68.5], [62, 84.5], [65, 86]], z: ARMS_FRONT },
      { h: [50, 16], n: [50, 26], p: [56, 51], sN: [42, 27], sF: [58, 27], pN: [51, 51], pF: [61, 51], aN: [[37.5, 39.5], [47.5, 49]], aF: [[67.5, 36.5], [64, 49]], lN: [[44.5, 67.7], [38, 84.5], [35, 86]], lF: [[62.5, 68], [62, 84.5], [65, 86]], z: ARMS_FRONT },
    ],
  },
  "torso-twists": {
    frames: [
      { ...FRONT, h: [48.5, 16], sN: [45.5, 27], sF: [54.5, 27], aN: [[40, 29.5], [42.5, 31]], aF: [[60.5, 29.5], [45.5, 32]], lN: [[42, 69], [39, 84.5], [36, 86]], lF: [[58, 69], [61, 84.5], [64, 86]], z: ARMS_FRONT },
      { ...FRONT, aN: [[34, 29], [43, 31.5]], aF: [[66, 29], [57, 31.5]], lN: [[42, 69], [39, 84.5], [36, 86]], lF: [[58, 69], [61, 84.5], [64, 86]], z: ARMS_FRONT },
      { ...FRONT, h: [51.5, 16], sN: [45.5, 27], sF: [54.5, 27], aN: [[39.5, 29.5], [54.5, 32]], aF: [[60, 29.5], [57.5, 31]], lN: [[42, 69], [39, 84.5], [36, 86]], lF: [[58, 69], [61, 84.5], [64, 86]], z: ARMS_FRONT },
    ],
  },
  "cat-cow": {
    frames: [
      { h: [77, 71], n: [70, 62], p: [45.5, 67.5], sN: [70, 62], sF: [62, 55.5], pF: [52, 57], pN: [45.5, 67.5], aN: [[70, 74], [70, 86]], lN: [[44, 85.5], [26, 86], [19, 86.5]] },
      { h: [79.5, 55.5], n: [70, 62.5], p: [45.5, 66.5], sN: [70, 62.5], sF: [62, 72.5], pF: [53, 74], pN: [45.5, 66.5], aN: [[70, 74], [70, 86]], lN: [[44, 85.5], [26, 86], [19, 86.5]] },
    ],
  },
  // Ankle band drills: the whole lower body, the band pulling the way the foot resists.
  "band-dorsiflexion": {
    band: [[96, 84], "tN"],
    props: [{ t: "line", a: [96, 90], b: [96, 78], w: 2 }],
    frames: [
      { ...SIT, lN: [[48, 82.5], [66, 83.5], [73, 80]] },
      { ...SIT, lN: [[48, 82.5], [66, 83.5], [64.5, 75.7]] },
    ],
  },
  // Open book, seen from directly above: lying on one side on a mat (head at
  // the left), knees bent and stacked in front. The top arm sweeps from the
  // bottom arm all the way over to the floor behind; the knees don't move.
  "thoracic-rotation": {
    floor: null,
    props: [{ t: "box", x: 6, y: 22, w: 84, h: 56 }],
    frames: [
      { h: [17, 50], n: [26, 50], p: [51, 50], aF: [[26, 62], [26, 74]], aN: [[28, 62], [29, 74]], lF: [[52, 67], [70, 67], [78, 67]], lN: [[54, 66], [72, 66], [80, 66]] },
      { h: [17, 49], n: [26, 50], p: [51, 50], aF: [[26, 62], [26, 74]], aN: [[27, 38], [27, 26]], lF: [[52, 67], [70, 67], [78, 67]], lN: [[54, 66], [72, 66], [80, 66]] },
    ],
  },
};
