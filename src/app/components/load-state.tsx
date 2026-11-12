"use client";

import { useSyncExternalStore } from "react";
import { useT, useFmt } from "@/app/features-provider";
import type { ApiError } from "@/lib/use-api";

/**
 * The two faces of "the network let us down", shared by every screen that
 * loads through useApi:
 *
 *   if (error && !data) return <LoadError error={error} onRetry={refresh} />;
 *   ...
 *   <StaleStrip error={error} fetchedAt={fetchedAt} onRetry={refresh} />
 *
 * A failed load must never be drawn as an empty state — "No plan yet" with a
 * Build button is a lie when the truth is "couldn't reach the server".
 */

function subscribeOnline(fn: () => void) {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
}

/** navigator.onLine as state. Only "offline" is trustworthy; "online" just means there is a network interface. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

/** Full-width replacement for a screen (or card) whose first load failed. */
export function LoadError({
  error,
  onRetry,
  compact = false,
  notFound,
}: {
  error?: ApiError | null;
  onRetry: () => void;
  /** Card-sized, for a section inside a page that otherwise works. */
  compact?: boolean;
  /** What to say for a 404, when the screen has its own wording (and its own way out). */
  notFound?: React.ReactNode;
}) {
  const t = useT();
  const online = useOnline();

  if (error?.status === 404 && notFound) return <>{notFound}</>;

  const offline = !online || error?.status === 0;
  return (
    <div role="alert" className={compact ? "sticker px-4 py-3 text-center" : "text-center py-12 px-4"}>
      {!compact && <p className="text-4xl mb-3" aria-hidden="true">{offline ? "📡" : "🥦"}</p>}
      <p className="text-sm font-extrabold text-ink">{offline ? t("load.offlineTitle") : t("load.failedTitle")}</p>
      <p className="text-xs text-moss font-semibold mt-1">{offline ? t("load.offlineHint") : t("load.failedHint")}</p>
      <button type="button" onClick={onRetry} className={`btn-quiet px-4 py-2.5 text-sm ${compact ? "mt-2.5" : "mt-4"}`}>
        {t("common.retry")}
      </button>
    </div>
  );
}

/**
 * Thin strip above content that is being shown from cache because the last
 * refresh failed. Renders nothing while everything is fine.
 */
export function StaleStrip({
  error,
  fetchedAt,
  onRetry,
  className = "",
}: {
  error: ApiError | null;
  fetchedAt: number | null;
  onRetry: () => void;
  className?: string;
}) {
  const t = useT();
  const fmt = useFmt();
  const online = useOnline();
  if (!error) return null;

  const offline = !online || error.status === 0;
  // Same day → just the time; older → the date too, so "07:12" can't be mistaken for today's.
  let when = "";
  if (fetchedAt) {
    const d = new Date(fetchedAt);
    const sameDay = d.toDateString() === new Date().toDateString();
    when = sameDay ? fmt.time(d) : `${fmt.date(d)}, ${fmt.time(d)}`;
  }
  const text = when
    ? (offline ? t("load.staleOffline") : t("load.staleFailed")).replace("{time}", when)
    : offline ? t("load.offlineTitle") : t("load.failedTitle");

  return (
    <div
      role="status"
      className={`flex items-center gap-2 bg-sun-soft border-2 border-sun rounded-xl px-3 py-1.5 ${className}`}
    >
      <span aria-hidden="true" className="text-sm flex-shrink-0">{offline ? "📡" : "⚠️"}</span>
      <p className="text-xs text-ink font-bold flex-1 min-w-0">{text}</p>
      <button type="button" onClick={onRetry} className="tap-target text-xs text-leaf font-extrabold underline underline-offset-2 flex-shrink-0">
        {t("common.retry")}
      </button>
    </div>
  );
}
