"use client";

import type { Segment } from "@/lib/guided-workout";
import type { DictKey } from "@/lib/dict";
import ExerciseVisual, { hasExerciseVisual } from "./exercise-visual";

/**
 * The yoga player's centre: the pose figure inside a slow progress ring
 * (no digits — a hold shouldn't feel like a countdown), the pose name, the
 * breath/alignment cue, and an optional in/out pacing line driven by the
 * elapsed time so it stays in step after pause/resume.
 */

interface FlowStageProps {
  seg: Segment;
  /** 0–1, how far through the hold we are. */
  pct: number;
  /** Seconds elapsed in this hold — drives the breath pacing. */
  elapsedSec: number;
  showBreath: boolean;
  /** The pose on screen: the one being held, or the one being moved into. */
  shown: Segment | null;
  /** Tap the figure for the how-to sheet. */
  onOpenGuide: () => void;
  t: (key: DictKey) => string;
}

/** ~5 s in, ~5 s out: a slow, unhurried rhythm that suits a held pose. */
const BREATH_SEC = 5;
const RING_R = 46;
const RING_C = 2 * Math.PI * RING_R;

export default function FlowStage({ seg, pct, elapsedSec, showBreath, shown, onOpenGuide, t }: FlowStageProps) {
  // Three states, drawn differently on purpose:
  //  - holding a pose: solid ring filling up, the figure large;
  //  - moving into the next pose: dashed ring, the figure small and faded, "Move into the pose";
  //  - settling in: no pose at all.
  const moving = !!seg.change;
  const pose = seg.kind === "work" ? seg : moving ? shown : null;
  const hasVisual = !!pose && hasExerciseVisual(pose.label, pose.art);
  const inhale = Math.floor(elapsedSec / BREATH_SEC) % 2 === 0;
  const breathing = showBreath && seg.kind === "work";

  return (
    <div className="flex flex-col items-center w-full max-w-sm" data-state={seg.kind === "work" ? "hold" : moving ? "moving" : "settle"}>
      {seg.context && <p className="label-xs mb-3">{seg.context}</p>}

      <div className="relative w-64 h-64 md:w-72 md:h-72" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full -rotate-90">
          <circle cx="50" cy="50" r={RING_R} fill="none" stroke={moving ? "var(--color-moss)" : "var(--color-ghost)"} strokeWidth={moving ? 1.5 : 5} strokeDasharray={moving ? "2 4" : undefined} />
          {!moving && (
            <circle
              cx="50"
              cy="50"
              r={RING_R}
              fill="none"
              stroke="var(--color-brocco)"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={RING_C}
              strokeDashoffset={RING_C * (1 - Math.min(1, Math.max(0, pct)))}
              style={{ transition: "stroke-dashoffset 0.25s linear" }}
            />
          )}
        </svg>
        <button
          type="button"
          onClick={onOpenGuide}
          disabled={!pose}
          aria-label={pose ? `${t("guide.open")}: ${pose.label}` : undefined}
          className={`absolute rounded-full flex items-center justify-center overflow-hidden ${
            moving ? "inset-12 bg-paper border-2 border-dashed border-moss" : "inset-4 bg-cream border-2 border-ink"
          }`}
        >
          {pose && hasVisual ? (
            <ExerciseVisual name={pose.label} art={pose.art} className={moving ? "w-[78%] h-[78%] bg-paper opacity-70" : "w-[80%] h-[80%]"} />
          ) : (
            <span className="text-6xl" aria-hidden="true">🧘</span>
          )}
        </button>
      </div>

      {moving && pose ? (
        <>
          <p className="label-xs mt-5">{seg.label}</p>
          <h1 className="text-2xl md:text-3xl font-extrabold text-moss mb-1">{pose.label}</h1>
          {pose.note && <p className="text-sm text-moss font-semibold max-w-xs">{pose.note}</p>}
        </>
      ) : (
        <>
          <h1 className="text-3xl md:text-4xl font-extrabold text-ink mt-5 mb-1">{seg.label}</h1>
          {seg.note && <p className="text-sm text-moss font-semibold max-w-xs">{seg.note}</p>}
        </>
      )}

      {/* Fixed-height slot so the layout doesn't jump when pacing is off or during "Settle in" */}
      <div className="h-10 mt-4 flex items-center justify-center gap-3">
        {breathing && (
          <>
            <span
              className="w-3 h-3 rounded-full bg-sky/70 flex-shrink-0"
              style={{ transform: inhale ? "scale(1.9)" : "scale(0.8)", transition: `transform ${BREATH_SEC}s ease-in-out` }}
            />
            <p className="text-sm text-sage font-bold" aria-live="polite">
              {inhale ? t("player.breatheIn") : t("player.breatheOut")}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
