"use client";

import { useEffect } from "react";
import { useT } from "@/app/features-provider";

/**
 * App-level error boundary: a render error on any screen lands here instead
 * of a blank page. The layout (tab bar, toasts) stays mounted around it, so
 * the user can also just tap another tab.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="min-h-[70dvh] max-w-2xl mx-auto px-4 flex items-center justify-center">
      <div role="alert" className="sticker-lg w-full max-w-sm px-5 py-6 text-center">
        <p className="text-4xl mb-3" aria-hidden="true">🥦</p>
        <h1 className="text-lg font-extrabold text-ink">{t("shell.errorTitle")}</h1>
        <p className="text-sm text-moss font-semibold mt-1.5">{t("shell.errorBody")}</p>
        <div className="flex gap-2 mt-5">
          {/* A hard navigation on purpose: client state is what just broke. */}
          <a href="/today" className="btn-quiet flex-1 py-2.5 text-sm">{t("shell.backToToday")}</a>
          <button type="button" onClick={reset} className="btn-brocco flex-1 py-2.5 text-sm">{t("common.retry")}</button>
        </div>
      </div>
    </main>
  );
}
