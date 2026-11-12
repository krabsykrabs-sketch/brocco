import type { FigureDef, Pose, PartKey } from "../exercise-figure";

/** y of a foot or hand resting on the floor. */
const FL = 86;

// --- Shared base poses ---------------------------------------------------------
// Prone work: side view, head RIGHT, toes planted at x≈16.

/** High plank: straight arms, hands under the shoulders, one line from head to heels. */
const HIGH_PLANK: Pose = {
  h: [80.5, 59.5], n: [71.5, 62], p: [47.7, 69],
  aN: [[71.5, 74], [72, FL]], aF: [[73.5, 74], [74, FL]],
  lN: [[30.6, 74], [13.5, 79], [16, FL]], lF: [[32.6, 74], [15.5, 79], [18, FL]],
};

/** Forearm plank: elbows under the shoulders, forearms flat on the floor. */
const FOREARM_PLANK: Pose = {
  h: [83, 71.5], n: [73.5, 73], p: [48.9, 75.5],
  aN: [[73.5, 85], [85.5, 85.5]], aF: [[75.5, 85], [87.5, 85.5]],
  lN: [[31.2, 77.2], [13.5, 79], [16, FL]], lF: [[33.2, 77.2], [15.5, 79], [18, FL]],
};

/** Mountain-climber plank: as the high plank, hips a touch higher so a knee can drive under the chest. */
const CLIMBER: Pose = {
  ...HIGH_PLANK, p: [48, 64.5],
  lN: [[30.5, 71.5], [13.5, 79], [16, FL]], lF: [[32.5, 71.5], [15.5, 79], [18, FL]],
};

/** Bottom of a push-up: chest near the floor, elbows bent back, body still one line. */
const PUSH_UP_BOTTOM: Pose = {
  h: [86.5, 75.5], n: [77, 77.5], p: [52, 78.5],
  aN: [[66.5, 72], [72, FL]], aF: [[68.5, 72], [74, FL]],
  lN: [[34, 79], [16, 79.5], [17, FL]], lF: [[36, 79], [18, 79.5], [19, FL]],
};

// Supine work: lying on the back, head RIGHT, feet LEFT.
const SUP_H: [number, number] = [84.5, 82];
const SUP_N: [number, number] = [75, 83.5];
const SUP_P: [number, number] = [50, 83.5];
/** Arms flat on the floor beside the body. */
const ARM_BY_SIDE: [[number, number], [number, number]] = [[63, 85], [51.5, 85.5]];
/** Paint order for lying figures whose near arm rests in front of the torso. */
const Z_SUPINE: PartKey[] = ["aF", "lF", "torso", "lN", "head", "aN"];

/** All fours: hands under shoulders, knees under hips, back flat. */
const ALL_FOURS: Pose = {
  h: [80.5, 60], n: [71.5, 63.5], p: [47, 66],
  aN: [[71.5, 75], [72, FL]], aF: [[73.5, 75], [74, FL]],
  lN: [[47, 85], [29, 85.5], [21.5, 86.5]], lF: [[49, 85], [31, 85.5], [23.5, 86.5]],
};

/** Dead bug tabletop: both arms straight up, both knees bent 90° above the hips. */
const DEAD_BUG_TABLE: Pose = {
  h: SUP_H, n: SUP_N, p: SUP_P,
  aN: [[75, 71.5], [75, 59.5]], aF: [[77, 71.5], [77.5, 59.5]],
  lN: [[50, 65.5], [32, 66], [30, 58.5]], lF: [[52, 65.5], [34, 65], [32, 57.5]],
};

// Side plank family: seen from the FRONT, feet LEFT, head RIGHT, propped on the
// bottom forearm (the F side, shaded); N is the top side.
const SIDE_PLANK: Pose = {
  h: [79.7, 62.8], n: [70.4, 64.7], p: [45.9, 69.8],
  sN: [68.8, 56.9], sF: [72, 72.5], pN: [44.9, 64.9], pF: [46.9, 74.7],
  aN: [[57.8, 52], [52, 62.5]],
  aF: [[72.6, 85], [81, 85.5]],
  lN: [[28, 71.5], [11.5, 77.5], [9, 81]],
  lF: [[29.3, 78.6], [11.7, 82.5], [9.5, 86]],
};

// Standing, front view.
const FRONT_STAND: Pose = {
  h: [50, 18], n: [50, 28], p: [50, 53],
  sN: [58, 29], sF: [42, 29], pN: [55, 53], pF: [45, 53],
  aN: [[60, 41], [61, 53]], aF: [[40, 41], [39, 53]],
  lN: [[57, 70], [59, 84.5], [62, 86.5]], lF: [[43, 70], [41, 84.5], [38, 86.5]],
  z: ["lF", "lN", "torso", "aF", "aN", "head"],
};

export const CORE: Record<string, FigureDef> = {
  // --- Planks and push-ups -------------------------------------------------------
  plank: { frames: [FOREARM_PLANK] },

  // Forearm plank ↔ high plank: the elbows are planted, then the hands.
  "plank-up-downs": {
    frames: [
      FOREARM_PLANK,
      // Halfway up: the near hand is planted and pushing, the far arm is still on its forearm.
      { h: [82, 66.5], n: [72.8, 68.5], p: [48.3, 72.5], aN: [[63.5, 76.5], [72, FL]], aF: [[75.5, 85], [87.5, 85.5]], lN: [[30.9, 75.6], [13.5, 79], [16, FL]], lF: [[32.9, 75.6], [15.5, 79], [18, FL]] },
      HIGH_PLANK,
    ],
  },

  "push-ups": { frames: [HIGH_PLANK, PUSH_UP_BOTTOM] },

  // Arms stay locked; only the chest sinks between the shoulders and rises again.
  "scapular-push-ups": {
    frames: [
      { ...HIGH_PLANK, h: [80.5, 65], n: [71.5, 67.5], aN: [[71.7, 76.5], [72, FL]], aF: [[73.7, 76.5], [74, FL]] },
      { ...HIGH_PLANK, h: [80.5, 58.5], n: [71.5, 61], aN: [[71.7, 73.5], [72, FL]], aF: [[73.7, 73.5], [74, FL]] },
    ],
  },

  // A push-up, then the extra push at the top that rounds the upper back.
  "push-up-plus": {
    frames: [
      PUSH_UP_BOTTOM,
      HIGH_PLANK,
      { ...HIGH_PLANK, h: [79.5, 60], n: [71, 56], aN: [[71.5, 71], [72, FL]], aF: [[73.5, 71], [74, FL]] },
    ],
  },

  // One hand taps the opposite shoulder, back down, then the other.
  "plank-shoulder-taps": {
    frames: [
      { ...HIGH_PLANK, aN: [[66, 72.5], [73.5, 65]] },
      HIGH_PLANK,
      { ...HIGH_PLANK, aF: [[68, 73.5], [73, 65.5]], z: ["lF", "torso", "lN", "aN", "aF", "head"] },
    ],
    key: 0,
  },

  "mountain-climbers": {
    frames: [
      { ...CLIMBER, lN: [[64.5, 72], [47.5, 77], [50.5, 83.5]] },
      // The switch: both feet off the floor, knees passing under the hips.
      { ...CLIMBER, lN: [[55, 80.5], [37.5, 77.5], [39.5, 84.5]], lF: [[57, 80.5], [39.5, 77.5], [41.5, 84.5]] },
      { ...CLIMBER, lF: [[66.5, 72], [49.5, 77], [52.5, 83.5]] },
    ],
    key: 0,
  },

  "pike-push-ups": {
    frames: [
      { h: [54.5, 75.5], n: [49.5, 66.8], p: [34.4, 46.9], aN: [[56.7, 76.4], [64, FL]], aF: [[58.7, 76.4], [66, FL]], lN: [[27.2, 63.5], [20, 80], [23, FL]], lF: [[29.2, 63.5], [22, 80], [25, FL]], z: ["aF", "lF", "torso", "lN", "head", "aN"] },
      { h: [75, 78.5], n: [68, 72], p: [47, 57], aN: [[58, 76], [64, FL]], aF: [[60, 76], [66, FL]], lN: [[33.5, 68.5], [20, 80], [23, FL]], lF: [[35.5, 68.5], [22, 80], [25, FL]], z: ["aF", "lF", "torso", "lN", "head", "aN"] },
    ],
  },

  // Standing forward fold → hands walk out to a high plank; the feet stay.
  inchworm: {
    frames: [
      { h: [37.5, 76], n: [33, 67.5], p: [15, 50], aN: [[39, 77], [45, FL]], aF: [[41, 77], [47, FL]], lN: [[15.5, 68], [16, 85], [24, FL]], lF: [[17.5, 68], [18, 85], [26, FL]] },
      { h: [58.5, 78], n: [53.7, 69.6], p: [37, 51], aN: [[61, 77.8], [68.5, FL]], aF: [[63, 77.8], [70.5, FL]], lN: [[29, 67.3], [19, 82], [24, FL]], lF: [[31, 67.3], [21, 82], [26, FL]] },
      { h: [87, 60.5], n: [78, 63], p: [54.2, 70], aN: [[78, 75], [78.5, FL]], aF: [[80, 75], [80.5, FL]], lN: [[37.1, 75], [20, 80], [23, FL]], lF: [[39.1, 75], [22, 80], [25, FL]] },
    ],
  },

  // --- Side planks (front view) --------------------------------------------------
  "side-plank": { frames: [{ ...SIDE_PLANK, aN: [[67.5, 45], [66.5, 33]] }] },

  "side-plank-hip-dips": {
    frames: [
      SIDE_PLANK,
      { ...SIDE_PLANK, p: [47.5, 77], pN: [47, 72], pF: [48, 82], aN: [[58.5, 56.5], [52, 66.5]], lN: [[29, 76], [11.5, 77.5], [9, 81]], lF: [[30, 83.5], [11.7, 82.5], [9.5, 86]] },
    ],
  },

  // Top ankle on the bench, bottom leg hanging free underneath it.
  "copenhagen-plank": {
    frames: [
      {
        h: [80.5, 63.5], n: [71, 64.5], p: [45.5, 65.5],
        sN: [70, 56.5], sF: [72, 72.5], pN: [45.5, 60.5], pF: [45.5, 70.5],
        aN: [[59, 51], [52, 60]],
        aF: [[72.6, 85], [81, 85.5]],
        lN: [[28, 63.5], [10.5, 65.5], [7, 64]],
        lF: [[28.5, 76.5], [12, 79], [9, 81.5]],
      },
    ],
    props: [
      { t: "box", x: 2, y: 70, w: 21, h: 4 },
      { t: "line", a: [4.5, 74], b: [4.5, 90], w: 2 },
    ],
  },

  // --- On the back (head right) --------------------------------------------------
  "hollow-body-hold": {
    frames: [
      { h: [83, 76.5], n: [74, 79], p: SUP_P, aN: [[84.5, 73], [95, 67.5]], aF: [[84, 71.5], [94, 65]], lN: [[32.5, 79.5], [15, 75], [7.5, 72.5]], lF: [[32.3, 78], [14.6, 72.5], [7, 70]] },
    ],
  },

  // The same banana, rocked toward the shoulders and then toward the hips.
  "hollow-rocks": {
    frames: [
      { h: [84.5, 80], n: [75, 82.5], p: [50.5, 81], aN: [[86.5, 79], [97, 73.5]], aF: [[86, 77.5], [96, 71]], lN: [[33.5, 74.5], [17, 67], [10, 63.5]], lF: [[33.5, 73], [17, 64.5], [10, 61]] },
      { h: [81.5, 68], n: [73.5, 73], p: [51, 84], aN: [[82, 64.5], [90, 55.5]], aF: [[81, 63.5], [88, 54]], lN: [[33, 82], [15, 79.5], [7.5, 78]], lF: [[33, 80.5], [15, 77], [7.5, 75.5]] },
    ],
  },

  // Opposite arm and leg reach away, back to tabletop, then the other pair.
  "dead-bug": {
    frames: [
      { ...DEAD_BUG_TABLE, aN: [[86, 78], [96.5, 73]], lF: [[32.5, 80], [15, 76.5], [7.5, 74]] },
      DEAD_BUG_TABLE,
      { ...DEAD_BUG_TABLE, aF: [[86, 76.5], [96, 70.5]], lN: [[32.5, 81], [15, 78], [7.5, 75.5]] },
    ],
    key: 0,
  },

  "bicycle-crunches": {
    frames: [
      { h: [80, 68.5], n: [72, 74], p: SUP_P, aN: [[69, 62.5], [81.5, 65]], aF: [[80, 62], [85, 70]], lN: [[58, 68], [40.5, 66], [33.5, 63]], lF: [[32.5, 80], [15, 76.5], [7.5, 74]], z: ["aF", "lF", "torso", "lN", "head", "aN"] },
      { h: [80, 68.5], n: [72, 74], p: SUP_P, aN: [[77, 63], [84, 70]], aF: [[68, 63.5], [80, 64]], lN: [[32.5, 81], [15, 78], [7.5, 75.5]], lF: [[59, 67.5], [41.5, 64.5], [34.5, 61.5]], z: ["aF", "lF", "torso", "lN", "head", "aN"] },
    ],
    key: 0,
  },

  "leg-raises": {
    frames: [
      { h: SUP_H, n: SUP_N, p: SUP_P, aN: ARM_BY_SIDE, lN: [[32.2, 81.5], [14.5, 79.5], [7, 77.5]], lF: [[32.2, 80], [14.5, 77], [7, 75]], z: Z_SUPINE },
      { h: SUP_H, n: SUP_N, p: SUP_P, aN: ARM_BY_SIDE, lN: [[39.7, 68.7], [29.4, 54], [25, 47.5]], lF: [[41, 68], [31.5, 52.8], [27.5, 46]], z: Z_SUPINE },
    ],
  },

  "reverse-crunch": {
    frames: [
      { h: SUP_H, n: SUP_N, p: SUP_P, aN: ARM_BY_SIDE, lN: [[50, 65.5], [32, 66], [30, 58.5]], lF: [[52, 65.5], [34, 65], [32, 57.5]], z: Z_SUPINE },
      { h: SUP_H, n: SUP_N, p: [53, 75.5], aN: ARM_BY_SIDE, lN: [[64, 61.5], [46.5, 58], [44, 51]], lF: [[66, 61.5], [48.5, 57], [46, 50]], z: Z_SUPINE },
    ],
  },

  "v-ups": {
    frames: [
      { h: [82.5, 82], n: [73, 83.5], p: [48, 83.5], aN: [[85, 84.5], [97, 85]], aF: [[85, 83], [97, 83]], lN: [[30, 84.5], [12, 85], [9, 78]], lF: [[30, 83.5], [12, 83.5], [9, 76.5]] },
      { h: [70, 55], n: [64.5, 63], p: [48, 82.5], aN: [[53, 59.5], [41.5, 56]], aF: [[53.5, 58], [42, 54]], lN: [[36.5, 68.5], [25, 54.5], [20.5, 48]], lF: [[37.5, 67.5], [26.5, 53], [22, 46.5]] },
    ],
  },

  "flutter-kicks": {
    frames: [
      { h: SUP_H, n: SUP_N, p: SUP_P, aN: [[63, 85], [52, 86]], lN: [[33.5, 76], [17.5, 67.5], [10.5, 64.5]], lF: [[32.2, 81.5], [14.5, 79.5], [7, 77.5]], z: Z_SUPINE },
      { h: SUP_H, n: SUP_N, p: SUP_P, aN: [[63, 85], [52, 86]], lN: [[32.2, 81.5], [14.5, 79.5], [7, 77.5]], lF: [[33.5, 76], [17.5, 67.5], [10.5, 64.5]], z: Z_SUPINE },
    ],
    key: 0,
  },

  // Side view (the front view piles torso, knees and arms into one blob): seated, leaning
  // back, feet off the floor. The clasped hands touch down beside the near hip, then
  // swing across to the far side, where they show behind the back.
  // --- Face down / all fours ------------------------------------------------------
  "superman-hold": {
    frames: [
      { h: [79.5, 68], n: [72, 76.5], p: [48, 83.5], aN: [[83.5, 74.5], [95, 71.5]], aF: [[83.5, 72.5], [95, 68.5]], lN: [[30.5, 80], [13, 75.5], [5.5, 73.5]], lF: [[30.5, 78.5], [13.2, 73], [5.8, 71]] },
    ],
  },

  // One arm and the opposite leg reach out, back to all fours, then the other pair.
  "bird-dog": {
    frames: [
      { ...ALL_FOURS, aN: [[83.5, 64.5], [95.5, 64.5]], lF: [[29, 66.5], [11, 66.5], [4.5, 70.5]] },
      ALL_FOURS,
      { ...ALL_FOURS, aF: [[85, 63], [97, 62.5]], lN: [[29, 67], [11, 67], [4.5, 71]] },
    ],
    key: 0,
  },

  // --- Standing / equipment -------------------------------------------------------
  "tricep-dips-chair": {
    frames: [
      { h: [36, 26.5], n: [35, 36], p: [38, 60], aN: [[34, 48], [33, 59.5]], aF: [[32, 48], [31, 59.5]], lN: [[51.4, 72], [64.8, 84], [68, 77]], lF: [[53.4, 72], [66.8, 84], [70, 77]] },
      { h: [37, 37.5], n: [36, 47], p: [40, 71.5], aN: [[24.5, 51], [33, 59.5]], aF: [[22.5, 51], [31, 59.5]], lN: [[57.5, 67.6], [64.8, 84], [68, 77]], lF: [[59.5, 67.6], [66.8, 84], [70, 77]] },
    ],
    props: [
      { t: "box", x: 12, y: 62, w: 22, h: 4 },
      { t: "line", a: [14, 66], b: [14, 90] },
      { t: "line", a: [32, 66], b: [32, 90] },
      { t: "line", a: [13, 62], b: [13, 34] },
    ],
  },

  // Band anchored at the side; hands at the chest, then pressed straight out (toward the viewer).
  "pallof-press": {
    frames: [
      { ...FRONT_STAND, aN: [[62.5, 40], [52, 40]], aF: [[37.5, 40], [48, 40]] },
      { ...FRONT_STAND, aN: [[54.5, 35.5], [51, 43]], aF: [[45.5, 35.5], [49, 43]] },
    ],
    props: [{ t: "line", a: [6, 90], b: [6, 28], w: 2.4 }],
    band: [[6, 41], "wF"],
  },

  // Side view so the walk is visible: tall, arms long, a weight in each hand.
  "farmers-carry": {
    frames: [
      { h: [50, 16], n: [50, 26], p: [50, 51], aN: [[51.5, 38], [52.5, 50]], aF: [[48, 38], [46.5, 50]], lN: [[57, 67.5], [62, 84.5], [69.5, 82]], lF: [[45, 68], [35.5, 82.5], [41, FL]] },
      { h: [50, 16], n: [50, 26], p: [50, 51], aN: [[51.5, 38], [52.5, 50]], aF: [[48, 38], [46.5, 50]], lN: [[45, 68], [35.5, 82.5], [41, FL]], lF: [[57, 67.5], [62, 84.5], [69.5, 82]] },
    ],
    weights: "both",
    key: 0,
  },

  "bent-over-rows": {
    frames: [
      { h: [62, 29], n: [54, 34.5], p: [35, 50.5], aN: [[54.5, 46.5], [55, 58.5]], aF: [[56.5, 46.5], [57.5, 58.5]], lN: [[41, 67.5], [38, 85], [46, FL]], lF: [[43, 67.5], [40, 85], [48, FL]] },
      { h: [62, 29], n: [54, 34.5], p: [35, 50.5], aN: [[43.5, 37], [46.5, 49]], aF: [[45.5, 36], [49, 48]], lN: [[41, 67.5], [38, 85], [46, FL]], lF: [[43, 67.5], [40, 85], [48, FL]] },
    ],
    weights: "both",
  },

  "shoulder-press": {
    frames: [
      { ...FRONT_STAND, aN: [[68, 39], [68.5, 27]], aF: [[32, 39], [31.5, 27]] },
      { ...FRONT_STAND, aN: [[61, 17.5], [62, 6]], aF: [[39, 17.5], [38, 6]] },
    ],
    weights: "both",
  },
};
