"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { artEntryFor, artPathFor, isRightSide } from "@/lib/exercise-art";
import { EXERCISE_FIGURES } from "@/lib/exercise-figures";
import { figureShapes, figureViewBox, keyPose, poseAt, repSeconds, type FigureDef, type Ink, type Shape } from "@/lib/exercise-figure";

/**
 * The picture of an exercise: an animated figure when we have drawn one, the
 * older still diagram when we haven't, nothing when we know neither.
 *
 * A "(right)" exercise is the same drawing mirrored, so the two sides of a
 * side plank don't look identical.
 */

/** Sticker tokens, so the figure is drawn in the same ink as the rest of the app. */
const COLOUR: Record<Ink, string> = {
  ink: "var(--color-ink)",
  body: "var(--color-card)",
  far: "var(--color-shade)",
  gear: "var(--color-ghost)",
};

function ShapeEl({ s }: { s: Shape }) {
  switch (s.k) {
    case "line":
      return <line x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} stroke={COLOUR[s.c]} strokeWidth={s.w} strokeLinecap="round" />;
    case "circle":
      return <circle cx={s.c0[0]} cy={s.c0[1]} r={s.r} fill={s.fill === "none" ? "none" : COLOUR[s.fill]} stroke={COLOUR[s.stroke]} strokeWidth={s.sw} />;
    case "rect":
      return <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={1.2} fill={s.fill === "none" ? "none" : COLOUR[s.fill]} stroke={COLOUR[s.stroke]} strokeWidth={s.sw} />;
    case "poly":
      return <polygon points={s.pts.map((p) => p.join(",")).join(" ")} fill={COLOUR[s.fill]} stroke={COLOUR[s.stroke]} strokeWidth={s.sw} strokeLinejoin="round" />;
  }
}

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

/** Live "reduce motion" preference; false on the server so the first client render matches. */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(REDUCED_QUERY);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false
  );
}

/** Seconds into the loop, advanced only while animating and visible. */
function useLoopClock(active: boolean, period: number): number {
  const [sec, setSec] = useState(0);
  const elapsedRef = useRef(0);
  useEffect(() => {
    if (!active || period <= 0) return;
    let raf = 0;
    let last = performance.now();
    let lastPaint = 0;
    const tick = (now: number) => {
      elapsedRef.current += Math.min(0.1, (now - last) / 1000);
      last = now;
      // ~30 fps is plenty for a pictogram and halves the React work.
      if (now - lastPaint > 33) {
        lastPaint = now;
        setSec(elapsedRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, period]);
  return sec;
}

export function FigureSvg({
  def,
  mirrored = false,
  animate = true,
  className,
  title,
}: {
  def: FigureDef;
  mirrored?: boolean;
  /** false = the still key pose (thumbnails, paused player). */
  animate?: boolean;
  className?: string;
  title?: string;
}) {
  const period = repSeconds(def);
  const reduced = useReducedMotion();
  const moving = animate && period > 0 && !reduced;
  const sec = useLoopClock(moving, period);
  const [vx, vy, vw, vh] = figureViewBox(def);

  // Without motion a movement is shown as its two ends side by side — a
  // single still of a squat is exactly the ambiguity this component exists to remove.
  if (period > 0 && reduced && animate) {
    const first = def.frames[0];
    const last = def.frames[def.frames.length - 1];
    return (
      <div className={`flex items-center justify-center gap-1 ${className ?? ""}`} role="img" aria-label={title}>
        {[first, last].map((pose, i) => (
          <svg key={i} viewBox={`${vx} ${vy} ${vw} ${vh}`} className="w-1/2 h-full" aria-hidden="true">
            <g transform={mirrored ? `translate(${2 * vx + vw} 0) scale(-1 1)` : undefined}>
              {figureShapes(def, pose).map((s, j) => <ShapeEl key={j} s={s} />)}
            </g>
          </svg>
        ))}
      </div>
    );
  }

  const pose = moving ? poseAt(def, sec) : keyPose(def);
  return (
    <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} className={className} role="img" aria-label={title}>
      <g transform={mirrored ? `translate(${2 * vx + vw} 0) scale(-1 1)` : undefined}>
        {figureShapes(def, pose).map((s, i) => <ShapeEl key={i} s={s} />)}
      </g>
    </svg>
  );
}

/** Do we have any picture — figure or still — for this exercise? */
export function hasExerciseVisual(name: string, art?: string | null): boolean {
  const entry = artEntryFor(name, art);
  return !!entry && (!!EXERCISE_FIGURES[entry.slug] || !!artPathFor(name, art));
}

export default function ExerciseVisual({
  name,
  art,
  animate = true,
  className,
}: {
  name: string;
  art?: string | null;
  animate?: boolean;
  className?: string;
}) {
  const entry = artEntryFor(name, art);
  if (!entry) return null;
  const mirrored = isRightSide(name);
  const def = EXERCISE_FIGURES[entry.slug];
  if (def) return <FigureSvg def={def} mirrored={mirrored} animate={animate} className={className} title={entry.label} />;
  const src = artPathFor(name, art);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={entry.label} className={`object-contain mix-blend-multiply ${mirrored ? "-scale-x-100" : ""} ${className ?? ""}`} />
  );
}
