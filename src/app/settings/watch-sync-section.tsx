"use client";

import { useState } from "react";
import { useT, useFmt, type Fmt } from "@/app/features-provider";
import { apiErrorMessage, apiJson, jsonInit } from "@/lib/use-api";
import { emitToast } from "@/lib/toast";
import { failureText, patchProfile, resyncProfile, type ProfileData, type T } from "./shared";

interface SyncData {
  created?: number; updated?: number; deleted?: number;
  hasActivePlan?: boolean; windowWorkouts?: number; desiredCount?: number;
  skippedType?: number; skippedNoTarget?: number; onCalendar?: number;
}

/**
 * Turn a sync result into a message that explains a "nothing changed"
 * outcome — the common confusion is that "0 new" can mean either
 * "already up to date" or "nothing to push", which need opposite fixes.
 */
function describeSync(d: SyncData, t: T, fmt: Fmt): string {
  const changed = (d.created || 0) + (d.updated || 0) + (d.deleted || 0);
  if (changed > 0) {
    return t("settings.syncChanged")
      .replace("{created}", String(d.created || 0))
      .replace("{updated}", String(d.updated || 0))
      .replace("{deleted}", String(d.deleted || 0));
  }
  // Nothing changed — say why.
  if (d.hasActivePlan === false) {
    return t("settings.syncNoPlan");
  }
  const desired = d.desiredCount || 0;
  if (desired > 0) {
    return fmt.plural(desired, t("settings.syncUpToDateOne"), t("settings.syncUpToDateMany")).replace("{n}", String(desired));
  }
  const inWindow = d.windowWorkouts || 0;
  if (inWindow === 0) {
    return t("settings.syncNothingScheduled");
  }
  // Workouts exist in the window but none were syncable.
  const bits: string[] = [];
  if (d.skippedType) bits.push(t("settings.syncSkippedType").replace("{n}", String(d.skippedType)));
  if (d.skippedNoTarget) bits.push(t("settings.syncSkippedNoTarget").replace("{n}", String(d.skippedNoTarget)));
  const why = bits.length ? ` — ${bits.join(", ")}` : "";
  return fmt.plural(inWindow, t("settings.syncNoneSyncableOne"), t("settings.syncNoneSyncableMany"))
    .replace("{n}", String(inWindow))
    .replace("{why}", why);
}

/**
 * Renders **bold** and `code` spans from a dictionary string, so the setup
 * steps translate as whole sentences instead of word-order-dependent fragments.
 */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") ? (
          <b key={i}>{p.slice(2, -2)}</b>
        ) : p.startsWith("`") ? (
          <code key={i} className="text-ink font-bold">{p.slice(1, -1)}</code>
        ) : (
          p
        )
      )}
    </>
  );
}

/**
 * Watch sync via intervals.icu — planned workouts are pushed to the user's
 * intervals.icu calendar, which forwards them to COROS / Garmin / Wahoo /
 * Polar / Suunto with full interval structure.
 *
 * Whether it is connected comes from the cached profile, not a local copy.
 */
export function WatchSyncSection({ profile }: { profile: ProfileData }) {
  const t = useT();
  const fmt = useFmt();
  const connected = profile.intervalsConnected;
  const connectedId = profile.intervalsAthleteId;
  const [athleteId, setAthleteId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  async function handleConnect() {
    setBusy(true);
    setMessage(null);
    try {
      const data = await apiJson<{ athleteName?: string | null; initialSync?: SyncData & { synced?: boolean } }>(
        "/api/intervals",
        jsonInit("POST", { athleteId, apiKey }),
      );
      const s = data.initialSync;
      setMessage(
        `${t("settings.connected")}${data.athleteName ? ` ${t("settings.connectedAs").replace("{name}", data.athleteName)}` : ""}.` +
          (s?.synced ? ` ${describeSync(s, t, fmt)}` : "")
      );
      patchProfile({ intervalsConnected: true, intervalsAthleteId: athleteId.trim() });
      resyncProfile();
      setAthleteId("");
      setApiKey("");
    } catch (e) {
      setMessage(failureText(e, t("settings.connectionFailed"), t("settings.connectionFailedRetry")));
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncNow() {
    setBusy(true);
    setMessage(null);
    try {
      const data = await apiJson<SyncData>("/api/intervals/sync", { method: "POST" });
      setMessage(describeSync(data, t, fmt));
    } catch (e) {
      setMessage(failureText(e, t("settings.syncFailed"), t("settings.syncFailedRetry")));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    setMessage(null);
    const before = patchProfile({ intervalsConnected: false, intervalsAthleteId: null }); // optimistic
    try {
      await apiJson("/api/intervals", { method: "DELETE" });
      patchProfile({ intervalsConnected: false, intervalsAthleteId: null });
      resyncProfile();
    } catch (e) {
      patchProfile(before); // still connected — say so
      emitToast({ text: apiErrorMessage(e, t("settings.disconnectFailed")), kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  const inputCls = "field";

  return (
    <section>
      <h2 className="text-lg font-extrabold mb-1">{t("settings.watchSync")}</h2>
      <p className="text-xs text-moss mb-3">
        {t("settings.watchSyncBlurb")}
      </p>
      <div className="sticker p-4 space-y-3">
        {connected ? (
          <>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-brocco border border-ink" />
              <span className="text-sm text-ink font-bold">{t("settings.connected")} ({t("settings.intervalsAthlete").replace("{id}", connectedId || "")})</span>
            </div>
            <p className="text-xs text-moss">
              {t("settings.watchConnectedHint")}
            </p>
            <div className="flex gap-3">
              <button
                onClick={handleSyncNow}
                disabled={busy}
                className="btn-quiet px-4 py-2 text-sm disabled:opacity-50"
              >
                {busy ? t("settings.working") : t("settings.syncNow")}
              </button>
              <button
                onClick={handleDisconnect}
                disabled={busy}
                className="btn-danger px-4 py-2 text-sm disabled:opacity-50"
              >
                {t("settings.disconnect")}
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              onClick={() => setShowHelp(!showHelp)}
              className="tap-target text-xs text-leaf font-bold underline underline-offset-2 hover:opacity-70"
            >
              {showHelp ? t("settings.hideSetupSteps") : t("settings.howToSetUp")}
            </button>
            {showHelp && (
              <ol className="text-xs text-moss space-y-1.5 list-decimal pl-4">
                <li>
                  {t("settings.setupStep1").split("{link}")[0]}
                  <a href="https://intervals.icu" target="_blank" rel="noreferrer" className="text-leaf font-bold underline">intervals.icu</a>
                  {t("settings.setupStep1").split("{link}")[1]}
                </li>
                <li>
                  <Rich text={t("settings.setupStep2")} />
                </li>
                <li>
                  <Rich text={t("settings.setupStep3")} />
                </li>
                <li>
                  <Rich text={t("settings.setupStep4")} />
                </li>
                <li>{t("settings.setupStep5")}</li>
              </ol>
            )}
            <input
              value={athleteId}
              onChange={(e) => setAthleteId(e.target.value)}
              placeholder={t("settings.athleteIdPlaceholder")}
              aria-label={t("settings.athleteIdPlaceholder")}
              autoComplete="off"
              className={inputCls}
            />
            <input
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={t("settings.apiKeyPlaceholder")}
              aria-label={t("settings.apiKeyPlaceholder")}
              type="password"
              autoComplete="off"
              className={inputCls}
            />
            <button
              onClick={handleConnect}
              disabled={busy || !athleteId.trim() || !apiKey.trim()}
              className="btn-brocco px-4 py-2 text-sm"
            >
              {busy ? t("settings.checking") : t("settings.connectAndSync")}
            </button>
          </>
        )}
        {message && <p className="text-sm text-moss">{message}</p>}
      </div>
    </section>
  );
}
