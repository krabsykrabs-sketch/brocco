/**
 * Long (loop) resistance bands. Where the band is fixed — under the feet, or to
 * something at knee, chest or overhead height — is what defines each exercise,
 * so every figure shows it: a post in the picture, or the band running to a foot.
 */
import type { FigureDef, Pose, Pt } from "../exercise-figure";
import { FL, arm, armA, leg, legA } from "./limbs";
import { BAR_FLOOR, BAR_PROP, CHIN_OVER, DEAD_HANG } from "./upper";

/** Both arms the same in a side view, the far one a hair behind. */
const both = (a: [Pt, Pt]): Pick<Pose, "aN" | "aF"> => ({ aN: a, aF: [[a[0][0] + 1.5, a[0][1] - 1], [a[1][0] + 1.5, a[1][1] - 1]] });
const legs = (hip: Pt, x = 47): Pick<Pose, "lN" | "lF"> => ({ lN: leg(hip, [x, FL - 1]), lF: leg(hip, [x + 2, FL - 1]) });

const TALL: Pose = { h: [48.5, 16], n: [48, 26], p: [47, 51], ...legs([47, 51]) };
/** Hinged at the hips with soft knees. */
const HINGE_P: Pt = [38, 56];
const HINGE: Pose = { h: [66.5, 40], n: [58, 44], p: HINGE_P, ...legs(HINGE_P) };

/** Standing, front view; the athlete's left (`N`) on the right of the picture. */
const FRONT: Pose = {
  h: [50, 16], n: [50, 26], p: [50, 51], sN: [58, 27], sF: [42, 27], pN: [55, 51], pF: [45, 51],
  lN: [[57, 68], [58, 84.5], [61, 86]], lF: [[43, 68], [42, 84.5], [39, 86]],
};
const UNDER_FEET: FigureDef["band"] = ["wN", "cN", "cF", "wF"];
const ARMS_FRONT: Pose["z"] = ["lF", "torso", "lN", "aF", "aN", "head"];

const post = (x: number, top: number): NonNullable<FigureDef["props"]>[number] => ({ t: "line", a: [x, 90], b: [x, top], w: 2.4 });

const SEATED = { p: [34, 82] as Pt, lN: leg([34, 82], [67, 83], -1, -70), lF: leg([34, 82], [68, 81.5], -1, -70) };
const KNEEL: Pose = { h: [44, 34], n: [43, 43.5], p: [41, 68.5], lN: [[43, 85.5], [26, 86], [19, 86.5]], lF: [[58, 68], [59, FL - 1], [67, FL]] };

export const BANDS: Record<string, FigureDef> = {
  "band-squats": {
    band: ["wN", "cN"],
    frames: [
      { ...TALL, ...both(arm([48, 26], [55, 28])) },
      { h: [53, 36], n: [48, 44.5], p: [33, 66], ...both(arm([48, 44.5], [56, 46])), ...legs([33, 66]) },
    ],
  },
  "band-deadlift": {
    band: ["wN", "cN"],
    frames: [
      { ...HINGE, ...both(arm([58, 44], [54, 67])) },
      { ...TALL, ...both(arm([48, 26], [51, 49.5])) },
    ],
  },
  "band-good-mornings": {
    band: ["n", "cN"],
    frames: [
      { ...TALL, ...both(arm([48, 26], [55, 30])) },
      { h: [75, 47], n: [65.5, 48.5], p: [41, 54], ...both(arm([65.5, 48.5], [70, 54])), ...legs([41, 54]) },
    ],
  },
  "band-pull-throughs": {
    props: [post(6, 66)],
    band: [[6, 74], "wN"],
    frames: [
      { h: [69, 42], n: [60.5, 46.5], p: [40, 57], ...both(arm([60.5, 46.5], [43, 62])), ...legs([40, 57], 50) },
      { h: [50.5, 16], n: [50, 26], p: [51, 51], ...both(arm([50, 26], [54, 49])), ...legs([51, 51], 50) },
    ],
  },
  "band-glute-kickbacks": {
    props: [post(84, 62)],
    band: [[84, 80], "cN"],
    frames: [
      { h: [60, 19.5], n: [56.5, 28.5], p: [48, 52], ...both(arm([56.5, 28.5], [78, 34])), lN: legA([48, 52], 78, 100, 20), lF: leg([48, 52], [52, FL - 1]) },
      { h: [64, 22], n: [59, 30], p: [48, 52], ...both(arm([59, 30], [80, 36])), lN: legA([48, 52], 142, 152, 80), lF: leg([48, 52], [52, FL - 1]) },
    ],
  },
  "band-seated-rows": {
    band: ["tN", "wN"],
    frames: [
      { h: [43, 49], n: [39, 57.5], ...SEATED, ...both(arm([39, 57.5], [61.5, 66])) },
      { h: [32, 47.5], n: [32.5, 57], ...SEATED, ...both(arm([32.5, 57], [39, 69])) },
    ],
  },
  "band-lat-pulldown": {
    props: [post(88, 5)],
    band: [[88, 7], "wN"],
    frames: [
      { ...KNEEL, ...both(armA([43, 43.5], -48, -42)) },
      { ...KNEEL, ...both(arm([43, 43.5], [49, 48])) },
    ],
  },
  "band-chest-press": {
    props: [post(6, 24)],
    band: [[6, 33], "wN"],
    frames: [
      { h: [50, 17], n: [49, 27], p: [46, 51.5], ...both(arm([49, 27], [53, 35])), lN: leg([46, 51.5], [59, FL - 1]), lF: leg([46, 51.5], [32, 83], 1, 30) },
      { h: [53, 17.5], n: [51.5, 27], p: [47, 51.5], ...both(armA([51.5, 27], 4, 0)), lN: leg([47, 51.5], [59, FL - 1]), lF: leg([47, 51.5], [32, 83], 1, 30) },
    ],
  },
  "band-triceps-pushdown": {
    props: [post(80, 5)],
    band: [[80, 7], "wN"],
    frames: [
      { ...TALL, ...both(armA([48, 26], 85, -30)) },
      { ...TALL, ...both(armA([48, 26], 88, 78)) },
    ],
  },
  "band-biceps-curls": {
    band: ["wN", "cN"],
    frames: [
      { ...TALL, ...both(armA([48, 26], 90, 78)) },
      { ...TALL, ...both(armA([48, 26], 92, -55)) },
    ],
  },
  "band-overhead-press": {
    band: UNDER_FEET,
    frames: [
      { ...FRONT, aN: [[69, 36], [64, 26]], aF: [[31, 36], [36, 26]], z: ARMS_FRONT },
      { ...FRONT, aN: [[62, 15.7], [62, 4]], aF: [[38, 15.7], [38, 4]], z: ARMS_FRONT },
    ],
  },
  "band-lateral-raises": {
    band: UNDER_FEET,
    frames: [
      { ...FRONT, aN: [[61.5, 38.8], [62, 50.5]], aF: [[38.5, 38.8], [38, 50.5]], z: ARMS_FRONT },
      { ...FRONT, aN: [[69.8, 29], [81.5, 30]], aF: [[30.2, 29], [18.5, 30]], z: ARMS_FRONT },
    ],
  },
  // Front view: anchored high on one side, pulled down across the body to the other hip.
  "band-wood-chop": {
    props: [post(8, 4)],
    band: [[8, 8], "wF"],
    frames: [
      { ...FRONT, h: [49, 16], aN: [[47.5, 25], [35.5, 20]], aF: [[32, 20], [33.5, 18]], z: ARMS_FRONT },
      { ...FRONT, h: [53, 17.5], n: [52, 27], sN: [60, 29], sF: [44, 27], aN: [[69, 37], [69, 49]], aF: [[53, 36], [65, 48]], z: ARMS_FRONT },
    ],
  },
  "band-assisted-pull-ups": {
    floor: BAR_FLOOR,
    props: BAR_PROP,
    band: [[48, 18], "cN", [52, 18]],
    frames: [DEAD_HANG, CHIN_OVER],
  },
};
