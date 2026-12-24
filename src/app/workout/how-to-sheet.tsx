"use client";

import { useEffect, useRef, useState } from "react";
import { useT, useLang } from "@/app/features-provider";
import { guideFor } from "@/lib/exercise-guide";
import { artEntryFor, artExtraViewsFor, isRightSide, type ArtViewKey } from "@/lib/exercise-art";
import { EXERCISE_FIGURES } from "@/lib/exercise-figures";
import { exerciseLoop } from "@/lib/exercise-loops";
import { useSheetHistory } from "@/lib/sheet-history";
import type { DictKey } from "@/lib/dict";

const VIEW_KEY: Record<ArtViewKey, DictKey> = { top: "art.viewTop", front: "art.viewFront", side: "art.viewSide", back: "art.viewBack" };
import ExerciseVisual, { hasExerciseVisual } from "./exercise-visual";

/**
 * "How do I do this?" — the big animated figure, the steps, the one cue and
 * the common mistake. Opens from the picture in the player (which pauses the
 * clock) and from the exercise list in a workout preview.
 *
 * Also where an athlete says "this picture isn't clear": that is the signal
 * that tells us which figure to redraw, instead of them leaving the app to
 * search for the exercise.
 */
export default function HowToSheet({
  name,
  art,
  note,
  onClose,
  ownHistory = true,
}: {
  name: string;
  art?: string | null;
  /** The workout's own note for this exercise, shown above the standing cue. */
  note?: string;
  onClose: () => void;
  /** False inside the player, which handles the back gesture for its own sheets. */
  ownHistory?: boolean;
}) {
  const t = useT();
  const lang = useLang();
  const guide = guideFor(name, art, lang);
  const [flagged, setFlagged] = useState(false);
  // A still can hide which leg crosses which; where a second angle was drawn, show it.
  const entry = artEntryFor(name, art);
  const extraViews = entry && !exerciseLoop(entry.slug) && !EXERCISE_FIGURES[entry.slug] ? artExtraViewsFor(name, art) : [];
  const closeRef = useRef<HTMLButtonElement>(null);
  useSheetHistory(() => { onClose(); return true; }, ownHistory);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function flagUnclear() {
    setFlagged(true);
    fetch("/api/exercise-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "unclear", name, art: art ?? null }),
    }).catch(() => {});
  }

  return (
    <div className="fixed inset-0 z-[95] bg-ink/40 flex items-end md:items-center justify-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${t("guide.howTo")}: ${name}`}
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-paper border-2 border-ink rounded-t-3xl md:rounded-3xl px-5 pt-4 pb-6 safe-bottom"
        onClick={(e) => e.stopPropagation()}
        data-testid="how-to-sheet"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="label-xs">{t("guide.howTo")}</p>
            <h2 className="text-2xl font-extrabold text-ink leading-tight">{name}</h2>
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            className="w-11 h-11 -mr-2 -mt-1 flex items-center justify-center text-moss hover:text-ink text-2xl leading-none flex-shrink-0"
            aria-label={t("common.close")}
          >
            &times;
          </button>
        </div>

        {hasExerciseVisual(name, art) && (
          <div className="mt-3 rounded-2xl bg-cream border-2 border-shade flex items-center justify-center">
            <ExerciseVisual name={name} art={art} className="w-full max-w-[300px] aspect-square" />
          </div>
        )}

        {extraViews.length > 0 && (
          <div className="mt-2 flex justify-center gap-3">
            {extraViews.map((v) => (
              <figure key={v.src} className="m-0 flex flex-col items-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={v.src} alt="" className={`w-28 h-28 object-contain mix-blend-multiply ${isRightSide(name) ? "-scale-x-100" : ""}`} />
                <figcaption className="text-[11px] text-moss font-bold">{t(VIEW_KEY[v.view])}</figcaption>
              </figure>
            ))}
          </div>
        )}

        {note && <p className="mt-3 text-sm text-moss font-semibold">{note}</p>}

        {guide ? (
          <>
            <ol className="mt-4 space-y-2">
              {guide.steps.map((step, i) => (
                <li key={i} className="flex gap-3 items-start">
                  <span className="flex-shrink-0 w-6 h-6 rounded-full bg-sprout border-2 border-ink text-ink text-xs font-extrabold flex items-center justify-center">{i + 1}</span>
                  <span className="text-base text-ink font-semibold leading-snug">{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-4 grid gap-2">
              <p className="rounded-xl bg-brocco-soft border-2 border-shade px-3 py-2 text-sm text-ink font-semibold">
                <span className="label-xs block mb-0.5">{t("guide.focus")}</span>
                {guide.cue}
              </p>
              <p className="rounded-xl bg-clay-soft border-2 border-shade px-3 py-2 text-sm text-ink font-semibold">
                <span className="label-xs block mb-0.5">{t("guide.avoid")}</span>
                {guide.avoid}
              </p>
            </div>
          </>
        ) : (
          <p className="mt-4 text-sm text-moss font-semibold">{t("guide.noGuide")}</p>
        )}

        <button onClick={onClose} className="btn-brocco w-full py-3 mt-5">
          {t("guide.resume")}
        </button>
        <div className="mt-2 text-center min-h-11 flex items-center justify-center">
          {flagged ? (
            <p className="text-xs text-moss font-bold" aria-live="polite">{t("guide.unclearThanks")}</p>
          ) : (
            <button onClick={flagUnclear} className="text-xs text-moss font-bold underline underline-offset-2 px-3 py-3">
              {t("guide.unclear")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
