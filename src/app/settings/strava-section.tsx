"use client";

import { useState } from "react";
import { useT, useFmt } from "@/app/features-provider";
import { apiJson } from "@/lib/use-api";
import { failureText, patchProfile, resyncProfile, type ProfileData } from "./shared";

export function StravaSection({ profile }: { profile: ProfileData }) {
  const t = useT();
  const fmt = useFmt();
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);

  async function handleSync() {
    setSyncing(true);
    setSyncResult(null);
    try {
      const data = await apiJson<{ newCount: number; totalChecked: number }>("/api/strava/sync", { method: "POST" });
      setSyncResult(
        (data.newCount > 0
          ? fmt.plural(data.newCount, t("settings.stravaSyncNewOne"), t("settings.stravaSyncNewMany")).replace("{n}", String(data.newCount))
          : t("settings.stravaSyncUpToDate")).replace("{checked}", String(data.totalChecked)),
      );
    } catch (e) {
      setSyncResult(failureText(e, t("settings.syncFailed")));
    } finally {
      setSyncing(false);
      // "Last synced" / the last error just changed on the server either way.
      resyncProfile();
    }
  }

  async function handleStravaDisconnect() {
    if (!confirm(t("settings.stravaDisconnectConfirm"))) return;
    setSyncing(true);
    setSyncResult(null);
    try {
      await apiJson("/api/strava/disconnect", { method: "POST" });
      patchProfile({ stravaConnected: false, stravaAthleteId: null, stravaLastSyncError: null, stravaNeedsReconnect: false });
      resyncProfile();
    } catch (e) {
      setSyncResult(failureText(e, t("settings.disconnectFailed")));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <section>
      <h2 className="text-lg font-extrabold mb-3">{t("settings.strava")}</h2>
      <div className="sticker p-4">
        {profile.stravaConnected ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full border border-ink ${profile.stravaNeedsReconnect ? "bg-clay" : "bg-brocco"}`} />
              <span className="text-sm text-ink font-bold">
                {t("settings.connected")} ({t("settings.stravaAthlete").replace("{id}", profile.stravaAthleteId || "")})
              </span>
            </div>
            {/* Sync health — was completely invisible before: a dead token
                just meant runs silently stopped appearing */}
            {profile.stravaNeedsReconnect ? (
              <div className="bg-clay-soft border-2 border-clay rounded-lg px-3 py-2">
                <p className="text-xs font-bold text-clay">
                  {t("settings.stravaExpired")}
                </p>
                <a
                  href="/api/strava/auth"
                  className="inline-block mt-1.5 text-xs font-extrabold text-ink underline underline-offset-2"
                >
                  {t("settings.reconnectStrava")}
                </a>
              </div>
            ) : (
              <p className="text-xs text-sage font-semibold">
                {t("settings.lastSynced")}:{" "}
                {profile.stravaLastSyncAt
                  ? fmt.date(profile.stravaLastSyncAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
                  : t("settings.never")}
                {profile.stravaLastSyncError ? (
                  <span className="text-clay font-bold"> · {t("settings.lastAttemptFailed")}: {profile.stravaLastSyncError}</span>
                ) : null}
              </p>
            )}
            <div className="flex gap-3">
              <button
                onClick={handleSync}
                disabled={syncing}
                className="btn-quiet px-4 py-2 text-sm disabled:opacity-50"
              >
                {syncing ? t("settings.syncing") : t("settings.syncNow")}
              </button>
              <button
                onClick={handleStravaDisconnect}
                disabled={syncing}
                className="btn-quiet px-4 py-2 text-sm text-clay disabled:opacity-50"
              >
                {t("settings.disconnect")}
              </button>
            </div>
            {syncResult && (
              <p className="text-sm text-moss">{syncResult}</p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-moss">
              {t("settings.connectStravaHint")}
            </p>
            <a
              href="/api/strava/auth"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-strava hover:bg-strava-press text-cream font-bold border-2 border-ink rounded-xl shadow-[2px_2px_0_var(--color-shade)] transition-colors text-sm"
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
                <path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169" />
              </svg>
              {t("settings.connectWithStrava")}
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
