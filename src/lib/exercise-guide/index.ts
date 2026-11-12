/**
 * How to do each exercise, in words — the half of the instruction a picture
 * can't carry (where the effort goes, what people get wrong).
 *
 * Keyed by exercise-art slug, one file per language. Deliberately tiny: the
 * athlete reads this on a phone between rounds, or hears the cue mid-effort.
 */
import type { Lang } from "@/lib/i18n";
import { artEntryFor } from "@/lib/exercise-art";
import { GUIDE_EN } from "./en";
import { GUIDE_DE } from "./de";
import { GUIDE_ES } from "./es";

export interface ExerciseGuide {
  /** 2-3 short imperative steps: set up, move, (return). */
  steps: string[];
  /** The one thing to think about while doing it. Spoken by the voice. */
  cue: string;
  /** The most common mistake. */
  avoid: string;
}

export const GUIDES: Record<Lang, Record<string, ExerciseGuide>> = { en: GUIDE_EN, de: GUIDE_DE, es: GUIDE_ES };

/** The how-to for an exercise as named in a workout, or null when we don't know it. */
export function guideFor(name: string, artKey: string | null | undefined, lang: Lang): ExerciseGuide | null {
  const entry = artEntryFor(name, artKey);
  if (!entry) return null;
  return GUIDES[lang]?.[entry.slug] ?? GUIDE_EN[entry.slug] ?? null;
}
