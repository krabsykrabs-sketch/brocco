import type { FigureDef, Pose } from "../exercise-figure";

/** y of a foot or hand resting on the floor. */
const FL = 86;

/** Shin lying back along the floor from a knee at x (kneeling, side view, facing right). */
const shinBack = (kx: number, dx = 0): [[number, number], [number, number], [number, number]] => [[kx + dx, 85], [kx - 18 + dx, 85.5], [kx - 26 + dx, FL]];

/** On hands and knees, side view: the base of cat and cow. */
const ALL_FOURS: Pose = {
  h: [77, 62], n: [68, 62.5], p: [43, 67],
  aN: [[68, 74.5], [68, FL]], aF: [[70, 74.5], [70, FL]],
  lN: shinBack(43), lF: shinBack(43, 2.5),
};

/** Warrior stance seen from the front: near (viewer's right) knee bent over the ankle, far leg straight. */
const WARRIOR_LEGS = {
  p: [51, 66] as [number, number], pN: [56, 66] as [number, number], pF: [46, 66] as [number, number],
  lN: [[74, 67], [74, 85], [82, FL]] as [[number, number], [number, number], [number, number]],
  lF: [[31.5, 75.5], [17, 85], [12, 86.5]] as [[number, number], [number, number], [number, number]],
};

export const YOGA: Record<string, FigureDef> = {
  // --- Floor, side view ---------------------------------------------------------
  "downward-dog": {
    frames: [{
      h: [68.5, 79], n: [63, 71], p: [43.5, 55],
      aN: [[72.5, 78.5], [82, FL]], aF: [[74.5, 78.5], [84, FL]],
      lN: [[33.5, 70], [24, 85], [32, FL]], lF: [[35.5, 70], [26.5, 85], [34.5, FL]],
    }],
  },
  "childs-pose": {
    frames: [{
      h: [67, 80.5], n: [58, 77], p: [34, 76],
      aN: [[70, 83], [82, FL]], aF: [[72, 82.5], [84, 85.5]],
      lN: [[51, 85], [33, 85.5], [25, FL]], lF: [[53, 85], [35, 85.5], [27, FL]],
    }],
  },
  "cat-pose": {
    // The torso is drawn as a triangle (shoulder, mid-back, pelvis) so the spine visibly rounds UP; the far arm sits exactly behind the near one.
    frames: [{ h: [72.5, 71.5], n: [68, 62], p: [43, 67], sN: [68, 62], sF: [55.5, 55.5], aN: [[68, 74], [68, FL]], lN: shinBack(43), lF: shinBack(43, 2.5) }],
  },
  "cow-pose": {
    // Same trick, the other way: the belly drops, head and tail lift.
    frames: [{ h: [76, 55], n: [68, 63.5], p: [43, 66], sN: [68, 63.5], sF: [56, 71], aN: [[68, 75], [68, FL]], lN: shinBack(43), lF: shinBack(43, 2.5) }],
  },
  "upward-dog": {
    frames: [{
      h: [71, 53], n: [68, 62], p: [48, 77],
      aN: [[68.5, 74], [69, FL]], aF: [[70.5, 74], [71, FL]],
      lN: [[30.5, 81.5], [13, 85], [5, FL]], lF: [[31.5, 81], [14, 84.5], [6, 85.5]],
    }],
  },
  "sphinx-pose": {
    frames: [{
      h: [75, 64], n: [71, 73], p: [48, 83.5],
      aN: [[72, 85], [84, FL]], aF: [[74, 84.5], [86, 85.5]],
      lN: [[30, 84.5], [12, 85.5], [5, FL]], lF: [[30, 84], [13, 85], [6, 85.5]],
    }],
  },
  "puppy-pose": {
    frames: [{
      h: [71.5, 80.5], n: [63, 77], p: [40, 67],
      aN: [[75, 81.5], [87, 85.5]], aF: [[76.5, 81], [88.5, 85]],
      lN: shinBack(40), lF: shinBack(40, 2.5),
    }],
  },
  savasana: {
    frames: [{
      h: [86, 82], n: [76.5, 83.5], p: [51.5, 83.5],
      aN: [[65, 85], [53, FL]],
      lN: [[33.5, 84.5], [15.5, 85.5], [11, 79.5]], lF: [[34, 84], [17, 85], [13.5, 78.5]],
      z: ["lF", "torso", "lN", "aN", "head"],
    }],
  },
  "legs-up-the-wall": {
    props: [{ t: "line", a: [66.5, 90], b: [66.5, 32] }],
    frames: [{
      h: [21, 82], n: [30.5, 83.5], p: [55.5, 83.5],
      aN: [[42, 85], [53, FL]],
      lN: [[60, 66], [61, 48], [53.5, 46.5]], lF: [[60.5, 66], [61.5, 47], [54, 44.5]],
      z: ["lF", "torso", "lN", "aN", "head"],
    }],
  },

  // --- Lunges, side view ----------------------------------------------------------
  "low-lunge": {
    frames: [{
      h: [51, 37.5], n: [50, 47], p: [48, 72],
      aN: [[51, 35], [52, 23]], aF: [[53, 35], [54.5, 23]],
      lN: [[65.5, 68], [65, 85.5], [73, FL]],
      lF: [[36, 85], [18, 85.5], [10, FL]],
    }],
  },
  "high-lunge": {
    frames: [{
      h: [50, 32.5], n: [49, 42], p: [48, 67],
      aN: [[50, 30], [51, 18]], aF: [[52, 30], [53.5, 18]],
      lN: [[66, 67.5], [66, 85.5], [74, FL]],
      lF: [[32, 75], [15, 80.5], [19.5, FL]],
    }],
  },
  "warrior-one": {
    frames: [{
      h: [50, 32.5], n: [49, 42], p: [47, 67],
      aN: [[51.5, 30], [51, 18]], aF: [[49, 30], [51, 18]],
      lN: [[65, 67.5], [65, 85.5], [73, FL]],
      lF: [[32.5, 77], [19, 85.5], [25, FL]],
    }],
  },
  "lizard-pose": {
    frames: [{
      h: [77, 70.5], n: [68, 74], p: [44, 72],
      aN: [[70, 85], [82, FL]], aF: [[72, 84.5], [84, 85.5]],
      lN: [[60, 64], [62, 85], [70, FL]],
      lF: [[27, 77.5], [10, 81.5], [13.5, FL]],
      z: ["lF", "aF", "aN", "torso", "lN", "head"],
    }],
  },
  "pigeon-pose": {
    frames: [{
      h: [59.5, 43.5], n: [57, 53], p: [50, 77],
      aN: [[59.5, 65], [62.5, 77]], aF: [[62, 65], [66, 77]],
      lN: [[66.5, 84.5], [52, 85.5], [45, FL]],
      lF: [[32.5, 82], [14.5, 85.5], [6.5, FL]],
      z: ["lF", "aF", "aN", "torso", "lN", "head"],
    }],
  },

  // --- Seated / kneeling, side view ------------------------------------------------
  "seated-twist": {
    frames: [{
      h: [41, 47.5], n: [40, 57], p: [40, 82], sN: [33.5, 57.5], sF: [47, 56.5],
      aN: [[30, 70.5], [26.5, 84.5]],
      aF: [[53.5, 66], [55, 54]],
      lN: [[52, 68.5], [58, 85.5], [66, FL]],
      lF: [[58, 83.5], [76, 85], [78.5, 77.5]],
      z: ["lF", "aN", "torso", "lN", "aF", "head"],
    }],
  },
  "boat-pose": {
    frames: [{
      h: [31, 51.5], n: [34, 61], p: [48, 82],
      aN: [[46, 62.5], [58, 64]], aF: [[46.5, 60.5], [58.5, 61.5]],
      lN: [[62, 70.5], [76, 59], [82.5, 54.5]], lF: [[63, 69], [77, 57], [83, 52]],
    }],
  },
  "chair-pose": {
    frames: [{
      h: [48.5, 30.5], n: [47, 40], p: [37, 63],
      aN: [[53.5, 30], [59.5, 19.5]], aF: [[55.5, 30.5], [62, 20.5]],
      lN: [[54, 69], [46, 85], [54, FL]], lF: [[55.5, 68.5], [48, 85], [56, FL]],
    }],
  },

  // --- Standing, front view ---------------------------------------------------------
  "mountain-pose": {
    frames: [{
      h: [50, 18], n: [50, 28], p: [50, 53], sN: [58, 28], sF: [42, 28], pN: [55.5, 53], pF: [44.5, 53],
      aN: [[63.5, 40], [65, 52]], aF: [[36.5, 40], [35, 52]],
      lN: [[55, 70], [54, 85], [58, 86.5]], lF: [[45, 70], [46, 85], [42, 86.5]],
      z: ["torso", "lF", "lN", "aF", "aN", "head"],
    }],
  },
  "tree-pose": {
    frames: [{
      h: [50, 18], n: [50, 28], p: [50, 53], sN: [58, 28], sF: [42, 28], pN: [55, 53], pF: [45, 53],
      aN: [[62, 40], [51.5, 37]], aF: [[38, 40], [48.5, 37]],
      lF: [[46, 70], [47, 85], [43, 86.5]],
      lN: [[72, 59], [52, 62.5], [49, 70]],
      z: ["torso", "lF", "lN", "aF", "aN", "head"],
    }],
  },
  "garland-pose": {
    frames: [{
      h: [50, 39], n: [50, 49], p: [50, 73], sN: [58, 49], sF: [42, 49], pN: [55, 73], pF: [45, 73],
      aN: [[62.5, 61], [51.5, 57]], aF: [[37.5, 61], [48.5, 57]],
      lN: [[67, 65], [62, 84.5], [68, 86.5]], lF: [[33, 65], [38, 84.5], [32, 86.5]],
      z: ["torso", "lF", "lN", "aF", "aN", "head"],
    }],
  },
  "wide-leg-forward-fold": {
    frames: [{
      h: [50, 79.5], n: [50, 70], p: [50, 54], sN: [58, 70], sF: [42, 70], pN: [55, 54], pF: [45, 54],
      aN: [[62, 77], [58, FL]], aF: [[38, 77], [42, FL]],
      lN: [[63.5, 69.5], [72, 85], [77, 86.5]], lF: [[36.5, 69.5], [28, 85], [23, 86.5]],
      z: ["lF", "lN", "torso", "aF", "aN", "head"],
    }],
  },
  "warrior-two": {
    frames: [{
      ...WARRIOR_LEGS,
      h: [52, 31], n: [51, 41], sN: [59, 41], sF: [43, 41],
      aN: [[71, 41], [83, 41]], aF: [[31, 41], [19, 41]],
    }],
  },
  "reverse-warrior": {
    frames: [{
      ...WARRIOR_LEGS,
      h: [39.5, 33.5], n: [44, 42], sN: [51.5, 39], sF: [37, 45.5],
      aN: [[50, 27], [44, 16.5]], aF: [[33.5, 57], [32, 69]],
      z: ["lF", "torso", "lN", "aF", "aN", "head"],
    }],
  },
  "triangle-pose": {
    frames: [{
      h: [83, 47.5], n: [73, 49.5], p: [50, 57], sN: [74, 57], sF: [72, 42], pN: [54, 60], pF: [46, 55],
      aN: [[73, 68.5], [71, 80]], aF: [[72, 30], [72, 18]],
      lN: [[63, 72.5], [72, 85], [80, FL]],
      lF: [[35, 70.5], [24, 85], [19, 86.5]],
    }],
  },
  "extended-side-angle": {
    frames: [{
      ...WARRIOR_LEGS,
      h: [77.5, 43.5], n: [70, 50], sN: [72.5, 55.5], sF: [67, 43],
      aN: [[72, 66], [63, 73]], aF: [[76, 34.5], [85.5, 27]],
    }],
  },
  "butterfly-pose": {
    frames: [{
      h: [50, 47], n: [50, 57], p: [50, 81], sN: [58, 57], sF: [42, 57], pN: [55, 81], pF: [45, 81],
      aN: [[61, 69.5], [53, 81]], aF: [[39, 69.5], [47, 81]],
      lN: [[72, 83], [53, 85], [50.5, 86.5]], lF: [[28, 83], [47, 85], [49.5, 86.5]],
      z: ["torso", "lF", "lN", "aF", "aN", "head"],
    }],
  },

  // --- Tangled ones: views chosen to pull the limbs apart ---------------------------
  "thread-the-needle": {
    // Side view: hips high over the knees, the chest turned so one shoulder and the ear are on the
    // floor, that arm lying under the body, the other hand planted with the elbow up.
    frames: [{
      h: [69, 81.5], n: [61, 75], p: [40, 67], sN: [60, 69], sF: [62, 81],
      aF: [[55.5, 84.5], [48, FL]],
      aN: [[71, 73], [79.5, 85.5]],
      lN: shinBack(40), lF: shinBack(40, 2.5),
      z: ["lF", "torso", "lN", "aF", "head", "aN"],
    }],
  },
  "supine-twist": {
    floor: null,
    frames: [{
      h: [48, 14.5], n: [50, 24], p: [52, 49], sN: [58, 24], sF: [42, 24], pN: [54, 51], pF: [51, 46.5],
      aN: [[70, 24], [82, 24.5]], aF: [[30, 24], [18, 24.5]],
      lN: [[72, 48], [70, 66], [75, 72]],
      lF: [[70, 42.5], [74, 60], [80, 65]],
      z: ["aF", "torso", "lN", "lF", "aN", "head"],
    }],
  },
  "frog-pose": {
    // From above, face down: thighs straight out to the sides, shins back, forearms forward.
    floor: null,
    frames: [{
      h: [50, 22], n: [50, 32], p: [50, 57], sN: [58, 32], sF: [42, 32], pN: [55, 57], pF: [45, 57],
      aN: [[62, 31], [61, 19]], aF: [[38, 31], [39, 19]],
      lN: [[73, 56], [73, 74], [80, 77]], lF: [[27, 56], [27, 74], [20, 77]],
    }],
  },
};
