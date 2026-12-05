/**
 * Every exercise figure, keyed by exercise-art slug. Split by family only to
 * keep each file readable; see ../exercise-figure.ts for the pose format and
 * AUTHORING.md next to this file for how to draw one.
 */
import type { FigureDef } from "../exercise-figure";
import { LEGS } from "./legs";
import { CORE } from "./core";
import { UPPER } from "./upper";
import { YOGA } from "./yoga";
import { TRX } from "./trx";
import { BANDS } from "./bands";
import { KETTLEBELL } from "./kettlebell";

export const EXERCISE_FIGURES: Record<string, FigureDef> = {
  ...LEGS,
  ...CORE,
  ...UPPER,
  ...YOGA,
  ...TRX,
  ...BANDS,
  ...KETTLEBELL,
};
