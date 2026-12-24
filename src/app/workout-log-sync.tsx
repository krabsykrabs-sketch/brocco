"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { flushWorkoutLogs, hasPendingWorkoutLogs } from "@/lib/workout-log";
import { emitDataChanged } from "@/lib/capture-context";
import { emitToast } from "@/lib/toast";
import { useT } from "./features-provider";

const HIDDEN_ON = ["/login", "/signup", "/legal", "/forgot-password", "/reset-password"];

/** Delivers workouts that were finished without a connection. Renders nothing. */
export function WorkoutLogSync() {
  const pathname = usePathname();
  const hidden = HIDDEN_ON.some((p) => pathname.startsWith(p));
  const t = useT();
  // The language arrives after the first render; read it when the toast is shown.
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    if (hidden) return;
    const flush = async () => {
      if (!hasPendingWorkoutLogs()) return;
      const sent = await flushWorkoutLogs();
      if (sent === 0) return;
      emitDataChanged(["activities", "plan"]);
      emitToast({ text: tRef.current("player.loggedLater"), kind: "success" });
    };
    void flush();
    const onVisible = () => { if (document.visibilityState === "visible") void flush(); };
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [hidden]);

  return null;
}
