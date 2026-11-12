"use client";

import { useState, useSyncExternalStore } from "react";
import { useT } from "@/app/features-provider";

/**
 * Branded boot splash: the full-body runner shown the moment the app opens.
 * Server-rendered visible so it paints before any JS runs — that's what makes
 * it a real loading screen rather than a post-load flourish — and it leaves
 * the moment the app has hydrated, not after a fixed ceremony. If hydration
 * is slow, a CSS cap (`.boot-splash` in globals.css) fades it at 600ms anyway:
 * the server-rendered page underneath is already readable.
 *
 * Shows once per browser session (PWA launch or first tab load); SPA
 * navigations never remount the root layout, so it doesn't reappear while
 * using the app.
 */

const BOOTED_KEY = "brocco_booted";
let bootedBefore: boolean | null = null;

/** Read once, before we set the flag ourselves — a mid-session reload skips the splash. */
function wasBootedBefore(): boolean {
  if (bootedBefore === null) {
    try {
      bootedBefore = !!sessionStorage.getItem(BOOTED_KEY);
      sessionStorage.setItem(BOOTED_KEY, "1");
    } catch {
      bootedBefore = false;
    }
  }
  return bootedBefore;
}

const subscribeNever = () => () => {};

export function BootSplash() {
  const t = useT();
  // "server" during SSR and hydration; flips on the client the moment React is live.
  const phase = useSyncExternalStore<"server" | "skip" | "ready">(
    subscribeNever,
    () => (wasBootedBefore() ? "skip" : "ready"),
    () => "server",
  );
  const [gone, setGone] = useState(false);

  if (phase === "skip" || gone) return null;

  return (
    <div
      className={`boot-splash fixed inset-0 z-[200] bg-cream flex flex-col items-center justify-center transition-opacity duration-200 ${
        phase === "ready" ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
      aria-hidden="true"
      onTransitionEnd={() => setGone(true)}
      onAnimationEnd={(e) => { if (e.animationName === "bootCap") setGone(true); }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/brocco-runner.png"
        alt=""
        width={411}
        height={540}
        fetchPriority="high"
        decoding="sync"
        className="h-44 w-auto boot-splash-run"
      />
      <p className="mt-6 text-2xl font-extrabold text-ink">brocco.run</p>
      <p className="text-xs text-moss mt-1 font-semibold">{t("auth.tagline")}</p>
    </div>
  );
}
