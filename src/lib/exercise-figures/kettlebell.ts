/**
 * Kettlebell work. The bell carries on along the forearm unless a pose says
 * where it sits (`bell`, in degrees): hanging below the hands, or resting on
 * the outside of the forearm in a rack or overhead.
 */
import type { FigureDef, Pose, Pt } from "../exercise-figure";
import { FL, arm, armA, leg, legA } from "./limbs";

const both = (a: [Pt, Pt]): Pick<Pose, "aN" | "aF"> => ({ aN: a, aF: [[a[0][0] + 1.5, a[0][1] - 1], [a[1][0] + 1.5, a[1][1] - 1]] });
const legs = (hip: Pt, x = 47): Pick<Pose, "lN" | "lF"> => ({ lN: leg(hip, [x, FL - 1]), lF: leg(hip, [x + 2, FL - 1]) });

const TALL: Pose = { h: [48.5, 16], n: [48, 26], p: [47, 51], ...legs([47, 51]) };
/** The backswing: hips back, flat back, hands high between the thighs. */
const HIKE: Pose = { h: [67, 40.5], n: [58.5, 45], p: [37, 58], ...legs([37, 58]) };

const FRONT: Pose = {
  h: [50, 16], n: [50, 26], p: [50, 51], sN: [58, 27], sF: [42, 27], pN: [55, 51], pF: [45, 51],
  lN: [[57, 68], [58, 84.5], [61, 86]], lF: [[43, 68], [42, 84.5], [39, 86]],
};
const ARMS_FRONT: Pose["z"] = ["lF", "torso", "lN", "aF", "aN", "head"];
const FREE_N: [Pt, Pt] = [[61.5, 39], [62.5, 50.5]];
const FREE_F: [Pt, Pt] = [[38.5, 39], [37.5, 50.5]];

export const KETTLEBELL: Record<string, FigureDef> = {
  "kettlebell-swing": {
    kettlebell: "two",
    frames: [
      { ...HIKE, ...both(arm([58.5, 45], [41, 61])) },
      { ...TALL, ...both(armA([48, 26], 4, -2)) },
    ],
  },
  "kettlebell-deadlift": {
    kettlebell: "two",
    frames: [
      { h: [66, 44], n: [57.5, 48.5], p: [36, 61], bell: 90, ...both(arm([57.5, 48.5], [55, 71.5])), ...legs([36, 61]) },
      { ...TALL, bell: 90, ...both(arm([48, 26], [51, 49.5])) },
    ],
  },
  "kettlebell-goblet-squat": {
    kettlebell: "two",
    frames: [
      { ...TALL, bell: 90, ...both(arm([48, 26], [56, 33])) },
      { h: [49, 37], n: [45.5, 46], p: [35, 68.5], bell: 90, ...both(arm([45.5, 46], [55, 52])), ...legs([35, 68.5]) },
    ],
  },
  "kettlebell-split-squat": {
    kettlebell: "two",
    frames: [
      { h: [46.5, 17], n: [46, 27], p: [45, 52], bell: 90, ...both(arm([46, 27], [54, 34])), lN: leg([45, 52], [58, FL - 1]), lF: leg([45, 52], [23, 79], 1, 70) },
      { h: [45.5, 32], n: [45, 42], p: [44, 67], bell: 90, ...both(arm([45, 42], [53, 49])), lN: leg([44, 67], [58, FL - 1]), lF: legA([44, 67], 112, 198, 70) },
    ],
  },
  "kettlebell-single-leg-deadlift": {
    kettlebell: "N",
    frames: [
      { ...TALL, bell: 90, aN: arm([48, 26], [51, 49.5]), aF: arm([48, 26], [47, 49]), lN: leg([47, 51], [48, FL - 1]), lF: legA([47, 51], 100, 118, 50) },
      { h: [78, 52], n: [69, 54.5], p: [45, 53], bell: 90, aN: armA([69, 54.5], 88, 88), aF: armA([69, 54.5], 130, 160), lN: leg([45, 53], [48, FL - 1]), lF: legA([45, 53], 184, 184, 100) },
    ],
  },
  "kettlebell-rows": {
    kettlebell: "N",
    frames: [
      { h: [65, 38], n: [56.5, 42.5], p: [35, 55], aN: arm([56.5, 42.5], [55, 66]), aF: arm([56.5, 42.5], [60, 63]), lN: leg([35, 55], [30, FL - 1]), lF: leg([35, 55], [55, FL - 1]), bell: 90 },
      { h: [65, 38], n: [56.5, 42.5], p: [35, 55], aN: arm([56.5, 42.5], [49, 52]), aF: arm([56.5, 42.5], [60, 63]), lN: leg([35, 55], [30, FL - 1]), lF: leg([35, 55], [55, FL - 1]), bell: 90 },
    ],
  },
  "kettlebell-press": {
    kettlebell: "N",
    frames: [
      { ...FRONT, bell: 40, aN: [[64, 37.5], [58, 28]], aF: FREE_F, z: ARMS_FRONT },
      { ...FRONT, bell: 60, aN: [[61.5, 15.5], [61, 4]], aF: FREE_F, z: ARMS_FRONT },
    ],
  },
  "kettlebell-clean": {
    kettlebell: "N",
    frames: [
      { ...HIKE, bell: 130, aN: arm([58.5, 45], [42, 62]), aF: armA([58.5, 45], 120, 150) },
      { ...TALL, bell: 100, aN: arm([48, 26], [53, 45]), aF: armA([48, 26], 105, 100) },
      { ...TALL, bell: 110, aN: arm([48, 26], [55, 28]), aF: armA([48, 26], 100, 85) },
    ],
  },
  "kettlebell-snatch": {
    kettlebell: "N",
    frames: [
      { ...HIKE, bell: 130, aN: arm([58.5, 45], [42, 62]), aF: armA([58.5, 45], 120, 150) },
      { ...TALL, bell: 100, aN: armA([48, 26], 15, 130), aF: armA([48, 26], 100, 80) },
      { ...TALL, bell: 115, aN: armA([48, 26], -84, -88), aF: armA([48, 26], 70, 40) },
    ],
  },
  "kettlebell-floor-press": {
    kettlebell: "N",
    frames: [
      { h: [76, 81.5], n: [66.5, 83.5], p: [41.5, 83.5], aN: [[55.5, 85], [56, 73]], aF: armA([66.5, 83.5], 175, 178), lN: leg([41.5, 83.5], [25, FL - 0.5], -1, 187), lF: leg([41.5, 83.5], [23, FL - 0.5], -1, 187), bell: 150, z: ["aF", "lF", "torso", "lN", "head", "aN"] },
      { h: [76, 81.5], n: [66.5, 83.5], p: [41.5, 83.5], aN: [[66, 71.5], [66, 59.5]], aF: armA([66.5, 83.5], 175, 178), lN: leg([41.5, 83.5], [25, FL - 0.5], -1, 187), lF: leg([41.5, 83.5], [23, FL - 0.5], -1, 187), bell: 150, z: ["aF", "lF", "torso", "lN", "head", "aN"] },
    ],
  },
  // Front view: the bell circles the head — in front of the face, past one ear,
  // behind, past the other.
  "kettlebell-halo": {
    kettlebell: "two",
    loop: "cycle",
    frames: [
      { ...FRONT, bell: 90, aN: [[66, 36], [55, 31]], aF: [[34, 36], [45, 31]], z: ARMS_FRONT },
      { ...FRONT, bell: 0, aN: [[70, 21], [64, 11]], aF: [[45, 17], [57, 12]], z: ARMS_FRONT },
      { ...FRONT, bell: -90, aN: [[65, 17], [54, 12]], aF: [[35, 17], [46, 12]], z: ["lF", "torso", "lN", "aF", "aN", "head"] },
    ],
  },
  "kettlebell-windmill": {
    kettlebell: "N",
    frames: [
      { ...FRONT, bell: 60, aN: [[61, 15.5], [61, 4]], aF: FREE_F, lN: [[60, 68], [64, 84.5], [67, 86]], lF: [[40, 68], [36, 84.5], [33, 86]], z: ARMS_FRONT },
      { h: [31, 45], n: [39, 49], p: [57, 54], sN: [42, 42], sF: [36, 56], pN: [62, 52], pF: [52, 57], bell: 60, aN: [[42.5, 30], [43, 18]], aF: [[35, 68], [36, 79.5]], lN: [[63, 68.5], [64, 84.5], [67, 86]], lF: [[44, 71], [36, 84.5], [33, 86]], z: ["lF", "torso", "lN", "aF", "aN", "head"] },
    ],
  },
  "kettlebell-sumo-squat": {
    kettlebell: "two",
    frames: [
      { ...FRONT, bell: 90, aN: [[58, 39], [51.5, 49]], aF: [[42, 39], [48.5, 49]], lN: [[62, 67.5], [68, 84.5], [71, 86]], lF: [[38, 67.5], [32, 84.5], [29, 86]], z: ARMS_FRONT },
      { h: [50, 31], n: [50, 41], p: [50, 66], sN: [58, 42], sF: [42, 42], pN: [55, 66], pF: [45, 66], bell: 90, aN: [[58, 54], [51.5, 64]], aF: [[42, 54], [48.5, 64]], lN: [[71, 68], [68, 84.5], [71, 86]], lF: [[29, 68], [32, 84.5], [29, 86]], z: ARMS_FRONT },
    ],
  },
  "kettlebell-suitcase-carry": {
    kettlebell: "N",
    frames: [
      { h: [50, 16], n: [50, 26], p: [50, 51], bell: 90, aN: [[51.5, 38], [52.5, 50]], aF: [[45, 38], [43, 49.5]], lN: [[57, 67.5], [62, 84.5], [69.5, 82]], lF: [[45, 68], [35.5, 82.5], [41, FL]] },
      { h: [50, 16], n: [50, 26], p: [50, 51], bell: 90, aN: [[51.5, 38], [52.5, 50]], aF: [[53, 38], [56, 49.5]], lN: [[45, 68], [35.5, 82.5], [41, FL]], lF: [[57, 67.5], [62, 84.5], [69.5, 82]] },
    ],
    key: 0,
  },
};
