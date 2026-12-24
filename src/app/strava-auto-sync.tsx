"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { emitDataChanged } from "@/lib/capture-context";
import { localToday } from "@/lib/local-date";
import { apiFetch } from "@/lib/use-api";

const STORAGE_KEY = "brocco_strava_sync_date";
const HIDDEN_ON = ["/login", "/signup", "/legal", "/forgot-password", "/reset-password"];

/**
 * Fires once per app load, throttled to once per local calendar day.
 * The server (/api/strava/auto-sync) is the authoritative gate — this
 * localStorage check just skips the round-trip on repeat opens same day.
 * Silent by design: no loading state, no error UI. Renders nothing.
 */
export function StravaAutoSync() {
  const pathname = usePathname();

  useEffect(() => {
    if (HIDDEN_ON.some((p) => pathname.startsWith(p))) return;

    // LOCAL calendar day — the UTC date flips at 01:00/02:00 in Europe, which
    // made the first open after midnight skip the sync it was owed.
    const todayStr = localToday();
    if (localStorage.getItem(STORAGE_KEY) === todayStr) return;

    let cancelled = false;
    apiFetch("/api/strava/auto-sync")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        // Only a day that is really done: a failed or partial pass, or one
        // running elsewhere, is asked for again on the next open.
        const unfinished = data.skipped === "error" || data.skipped === "sync_in_progress" || data.storeErrors > 0;
        if (!unfinished) localStorage.setItem(STORAGE_KEY, todayStr);
        if (data.ok && data.newCount > 0) {
          emitDataChanged(["activities", "plan", "calendar"]);
        }
      })
      .catch(() => {
        // Silent — this is a background convenience sync, not user-initiated
      });

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
