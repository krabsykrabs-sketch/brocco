"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "./features-provider";
import { readActiveWorkout, onActiveWorkoutChange, type ActiveWorkoutSnapshot } from "@/lib/workout-resume";

// In a chat it would sit on top of the message box.
const HIDDEN_ON = ["/workout", "/chat", "/kitchen/chat", "/login", "/signup", "/legal", "/forgot-password", "/reset-password"];

/**
 * A workout left mid-way (back gesture, a tab, a link) follows you around as
 * a small pill above the tab bar — one tap and you're back where you were.
 */
export function ResumeWorkoutPill() {
  const pathname = usePathname();
  const t = useT();
  const [snap, setSnap] = useState<ActiveWorkoutSnapshot | null>(null);

  useEffect(() => {
    const refresh = () => setSnap(readActiveWorkout());
    refresh();
    return onActiveWorkoutChange(refresh);
  }, [pathname]);

  if (!snap || HIDDEN_ON.some((p) => pathname.startsWith(p))) return null;

  return (
    <div
      className="fixed left-0 right-0 bottom-16 md:bottom-4 z-40 flex justify-center px-4 pb-2 pointer-events-none"
      style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <Link
        href="/workout?resume=1"
        data-testid="resume-workout-pill"
        className="pointer-events-auto btn-brocco flex items-center gap-2 max-w-full px-4 py-2 text-sm shadow-[2px_2px_0_var(--color-shade)]"
      >
        <span>▶</span>
        <span className="font-extrabold flex-shrink-0">{t("workout.resumePill")}</span>
        <span className="text-xs text-leaf font-bold truncate">
          {snap.title} · {snap.workDone}/{snap.workTotal}
        </span>
      </Link>
    </div>
  );
}
