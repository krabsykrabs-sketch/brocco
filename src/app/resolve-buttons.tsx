"use client";

import { useState } from "react";
import { useT } from "@/app/features-provider";
import { emitToast } from "@/lib/toast";
import { apiFetch } from "@/lib/use-api";
import { emitDataChanged } from "@/lib/capture-context";

/** Takes a "skipped" back. Outlives the button that offered it (toast action), hence no component state. */
async function reopenWorkout(workoutId: string, failedText: string) {
  try {
    const res = await apiFetch(`/api/workouts/${workoutId}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ outcome: "reopen" }),
    });
    if (!res.ok) throw new Error();
    emitDataChanged(["activities", "plan"]);
  } catch {
    emitToast({ text: failedText, kind: "error" });
  }
}

/** "Skipped" with the way back next to it, for the rows of Today and the calendar's day view. */
export function SkippedNote({ workoutId }: { workoutId: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <p className="text-sm font-bold text-moss">{t("confirm.skipped")}</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await reopenWorkout(workoutId, t("common.somethingWrong"));
          setBusy(false);
        }}
        className="tap-target text-xs text-leaf font-bold underline underline-offset-2 disabled:opacity-50"
      >
        {t("common.undo")}
      </button>
    </div>
  );
}

/**
 * Done / Skipped for a planned session the app cannot detect by itself.
 * Self-contained: posts the answer and broadcasts a data change, so it can
 * sit inside any row (even a Link — clicks never bubble out) and every
 * screen refetches on its own.
 */
export function ResolveButtons({ workoutId, compact = false }: { workoutId: string; compact?: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState<"done" | "skipped" | null>(null);

  async function resolve(outcome: "done" | "skipped") {
    setBusy(outcome);
    try {
      const res = await apiFetch(`/api/workouts/${workoutId}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outcome }),
      });
      if (!res.ok) throw new Error();
      emitToast(
        outcome === "done"
          ? { text: t("confirm.markedDone"), kind: "success" }
          : {
              text: t("confirm.markedSkipped"),
              kind: "info",
              action: { label: t("common.undo"), run: () => reopenWorkout(workoutId, t("common.somethingWrong")) },
            }
      );
      emitDataChanged(["activities", "plan"]);
    } catch {
      emitToast({ text: t("common.somethingWrong"), kind: "error" });
    } finally {
      setBusy(null);
    }
  }

  // Visual size stays small; .tap-target gives each button a 44px hit box
  // (these get pressed with a sweaty thumb right after a session).
  const size = compact ? "tap-target whitespace-nowrap px-2 py-0.5 text-[11px]" : "tap-target whitespace-nowrap px-2.5 py-1 text-xs";
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <button onClick={() => resolve("done")} disabled={busy !== null} className={`btn-brocco ${size} disabled:opacity-50`}>
        ✓ {busy === "done" ? "…" : t("confirm.done")}
      </button>
      <button onClick={() => resolve("skipped")} disabled={busy !== null} className={`btn-quiet ${size} disabled:opacity-50`}>
        {busy === "skipped" ? "…" : t("confirm.skipped")}
      </button>
    </div>
  );
}
