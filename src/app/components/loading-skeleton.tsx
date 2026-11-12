"use client";

import { useT } from "@/app/features-provider";

/**
 * Sticker-shaped placeholder cards: the outline of a screen while it loads.
 * Purely decorative — screen readers get the one "Loading…" status line.
 */
export function LoadingSkeleton() {
  const t = useT();
  return (
    <main className="min-h-screen max-w-2xl mx-auto px-4 safe-top" role="status" aria-busy="true">
      <span className="sr-only">{t("common.loading")}</span>
      <div className="space-y-3 mt-10" aria-hidden="true">
        <div className="h-6 w-40 bg-shade/60 rounded-lg animate-pulse" />
        <div className="sticker-lg px-4 py-4 space-y-2">
          <div className="h-3 bg-shade/60 rounded animate-pulse w-full" />
          <div className="h-3 bg-shade/60 rounded animate-pulse w-2/3" />
        </div>
        <div className="sticker px-4 py-5">
          <div className="h-3 bg-shade/60 rounded animate-pulse w-1/2" />
        </div>
        <div className="sticker px-4 py-5">
          <div className="h-3 bg-shade/60 rounded animate-pulse w-3/5" />
        </div>
      </div>
    </main>
  );
}
