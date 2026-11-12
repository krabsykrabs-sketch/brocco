"use client";

import { useEffect, useState } from "react";
import { useT, useFmt } from "@/app/features-provider";
import { apiFetch, apiJson, jsonInit, useApi } from "@/lib/use-api";
import { LoadError } from "@/app/components/load-state";
import { failureText } from "./shared";

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** What this browser says about push, independent of the server. */
type DeviceState = "loading" | "unsupported" | "denied" | "off" | "on";

/**
 * Per-device push notification controls. Push reaches the phone even with
 * the app closed — this is what makes event reminders real.
 *
 * Two inputs decide what is shown: the server's VAPID config (useApi) and
 * this device's own permission / subscription (asked of the browser).
 */
export function NotificationSettings() {
  const t = useT();
  const fmt = useFmt();
  const vapid = useApi<{ configured: boolean; publicKey: string | null }>("/api/push/vapid");
  const [device, setDevice] = useState<DeviceState>("loading");
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      let next: DeviceState;
      try {
        if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
          next = "unsupported";
        } else if (Notification.permission === "denied") {
          next = "denied";
        } else {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager.getSubscription();
          next = sub ? "on" : "off";
        }
      } catch {
        next = "unsupported";
      }
      if (!cancelled) setDevice(next);
    }
    check();
    return () => {
      cancelled = true;
    };
  }, []);

  // Same precedence as ever: can't do push at all → server not set up →
  // blocked in the browser → on/off. A failed config load is its own state,
  // not "unsupported".
  const loadFailed = device !== "unsupported" && !vapid.data && !!vapid.error;
  const status: DeviceState | "unconfigured" | "failed" =
    device === "unsupported" ? "unsupported"
    : loadFailed ? "failed"
    : !vapid.data ? "loading"
    : !vapid.data.configured ? "unconfigured"
    : device;

  async function enable() {
    setBusy(true);
    setTestResult(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setDevice(permission === "denied" ? "denied" : "off");
        return;
      }
      const publicKey = vapid.data?.publicKey;
      if (!publicKey) throw new Error();
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
      await apiJson("/api/push/subscribe", jsonInit("POST", sub.toJSON()));
      setDevice("on");
    } catch {
      setTestResult(t("settings.enableFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setTestResult(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await apiFetch("/api/push/unsubscribe", jsonInit("POST", { endpoint: sub.endpoint }));
        await sub.unsubscribe();
      }
      setDevice("off");
    } catch {
      setTestResult(t("settings.disableFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setTestResult(null);
    try {
      const data = await apiJson<{ sent: number }>("/api/push/test", { method: "POST" });
      setTestResult(fmt.plural(data.sent, t("settings.testSentOne"), t("settings.testSentMany")).replace("{n}", String(data.sent)));
    } catch (e) {
      setTestResult(failureText(e, t("settings.testFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2 className="text-lg font-extrabold mb-1">{t("settings.notifications")}</h2>
      <p className="text-xs text-moss mb-3">
        {t("settings.notificationsBlurb")}
      </p>
      {status === "failed" ? (
        <LoadError error={vapid.error} onRetry={vapid.refresh} compact />
      ) : (
        <div className="sticker p-4 space-y-3">
          {status === "loading" && <p className="text-sm text-moss">{t("settings.checking")}</p>}
          {status === "unsupported" && (
            <p className="text-sm text-moss">
              {t("settings.pushUnsupported")}
            </p>
          )}
          {status === "unconfigured" && (
            <p className="text-sm text-moss">{t("settings.pushUnconfigured")}</p>
          )}
          {status === "denied" && (
            <p className="text-sm text-moss">
              {t("settings.pushDenied")}
            </p>
          )}
          {status === "off" && (
            <button
              onClick={enable}
              disabled={busy}
              className="btn-brocco px-4 py-2 text-sm"
            >
              {busy ? t("settings.enabling") : t("settings.enableOnDevice")}
            </button>
          )}
          {status === "on" && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-brocco border border-ink" />
                <span className="text-sm text-ink font-bold">{t("settings.enabledOnDevice")}</span>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={sendTest}
                  disabled={busy}
                  className="btn-quiet px-4 py-2 text-sm disabled:opacity-50"
                >
                  {t("settings.sendTestNotification")}
                </button>
                <button
                  onClick={disable}
                  disabled={busy}
                  className="tap-target px-4 py-2 text-sm text-moss font-bold hover:text-ink transition-colors"
                >
                  {t("settings.disable")}
                </button>
              </div>
            </div>
          )}
          {testResult && <p className="text-xs text-moss">{testResult}</p>}
        </div>
      )}
    </section>
  );
}
