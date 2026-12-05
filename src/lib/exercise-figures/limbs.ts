import type { Pt } from "../exercise-figure";

// --- Limb helpers ----------------------------------------------------------------
// Poses are easier to get right from "where is the hip, where is the foot" than from
// hand-placed knees: these solve the middle joint so a limb always keeps its length.

/** y of a foot or hand resting on the floor (floor line at 90, minus half the limb and its outline). */
export const FL = 86;

export const THIGH = 18, SHIN = 16, FOOT = 8, UPPER = 12, FORE = 12;
export const r1 = (v: number) => Math.round(v * 10) / 10;
/** A point `len` from `o` in direction `deg` (0 = right, 90 = down, -90 = up). */
export const polar = (o: Pt, deg: number, len: number): Pt => [r1(o[0] + Math.cos((deg * Math.PI) / 180) * len), r1(o[1] + Math.sin((deg * Math.PI) / 180) * len)];

/** Middle joint and (reachable) end of a two-segment limb. `bend` 1 = forward for an upright body facing right. */
export function reach(root: Pt, end: Pt, l1: number, l2: number, bend: 1 | -1): [Pt, Pt] {
  const dx = end[0] - root[0], dy = end[1] - root[1];
  const full = Math.hypot(dx, dy) || 0.01;
  const d = Math.min(full, l1 + l2 - 0.05);
  const ux = dx / full, uy = dy / full;
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  return [[r1(root[0] + ux * along + bend * uy * off), r1(root[1] + uy * along - bend * ux * off)], [r1(root[0] + ux * d), r1(root[1] + uy * d)]];
}
/** Leg from the hip to an ankle position; `foot` is the direction the toes point (7 = flat on the floor, facing right). */
export function leg(hip: Pt, ankle: Pt, bend: 1 | -1 = 1, foot = 7): [Pt, Pt, Pt] {
  const [k, a] = reach(hip, ankle, THIGH, SHIN, bend);
  return [k, a, polar(a, foot, FOOT)];
}
/** Leg by angles: thigh direction, shin direction, foot direction. */
export function legA(hip: Pt, thigh: number, shin: number, foot: number): [Pt, Pt, Pt] {
  const k = polar(hip, thigh, THIGH);
  const a = polar(k, shin, SHIN);
  return [k, a, polar(a, foot, FOOT)];
}
/** Arm from the shoulder to a wrist position; `bend` -1 = elbow behind/below for an upright body facing right. */
export function arm(shoulder: Pt, wrist: Pt, bend: 1 | -1 = -1): [Pt, Pt] {
  return reach(shoulder, wrist, UPPER, FORE, bend);
}
/** Arm by angles: upper-arm direction, forearm direction. */
export function armA(shoulder: Pt, upper: number, fore: number): [Pt, Pt] {
  const e = polar(shoulder, upper, UPPER);
  return [e, polar(e, fore, FORE)];
}
