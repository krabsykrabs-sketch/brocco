import versions from "./exercise-loops.json";

/**
 * Exercises that have a rendered 3D animation (scripts/exercise-rig), keyed by
 * slug. The JSON is written by `render.mjs manifest` and holds a content hash
 * per exercise: the service worker keeps /exercise-art/ files forever, so a
 * redrawn animation needs a new URL.
 */
const VERSIONS: Record<string, string> = versions;

export interface ExerciseLoop {
  /** Endless animated WebP. */
  src: string;
  /** One frame, for thumbnails and reduced motion. */
  still: string;
}

export function exerciseLoop(slug: string): ExerciseLoop | null {
  const v = VERSIONS[slug];
  return v ? { src: `/exercise-art/loops/${slug}.webp?v=${v}`, still: `/exercise-art/loops/${slug}-still.webp?v=${v}` } : null;
}
